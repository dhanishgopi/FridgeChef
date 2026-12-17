import { validateServings } from "./advanced";
import { cookingGuides, ingredientName, parseRecipeOutput, recipeMissing, requestedRecipeIngredient, tidyQuantities, tidyOnlineRecipe, noRestriction } from "./recipeOutput";
import { askOnlineAI, cancelOnlineAI, onlineAIReady } from "./gemini";
import { initLlama } from "llama.rn";
import RNFS from "react-native-fs";
import TextRecognition from "@react-native-ml-kit/text-recognition";
import { Food, daysLeft } from "./core";
import { parseFoodLabel } from "./labelParser";
import { findOnlineRecipe } from "./mealDb";
import { vegetableGuide } from "./flexibleGuide";
import { ChatMessage, cleanChatAnswer, fridgeChatContext, weakChatAnswer } from "./chatLogic";

const modelPath = RNFS.DocumentDirectoryPath + "/qwen3-0.6b-q8.gguf";
let modelCopy: Promise<void> | undefined;
let generating = false;
let activeChat:
  | {
      context?: Awaited<ReturnType<typeof initLlama>>;
      stopped: boolean;
      timedOut: boolean;
    }
  | undefined;
export async function stopFridgeChat() {
  cancelOnlineAI();
  const job = activeChat;
  if (!job) return;
  job.stopped = true;
  await job.context?.stopCompletion();
}

// Install the bundled model once into private storage for memory-mapped inference.
async function prepareModel() {
  if (!modelCopy)
    modelCopy = (async () => {
      if (await RNFS.exists(modelPath)) return;
      const temporary = modelPath + ".partial";
      if (await RNFS.exists(temporary)) await RNFS.unlink(temporary);
      await RNFS.copyFileAssets("qwen3-0.6b-q8.gguf", temporary);
      const info = await RNFS.stat(temporary);
      if (Number(info.size) < 600000000)
        throw Error(
          "The bundled AI model is incomplete. Reinstall the full APK.",
        );
      await RNFS.moveFile(temporary, modelPath);
    })().catch((error) => {
      modelCopy = undefined;
      throw error;
    });
  await modelCopy;
}

export async function prepareOfflineAI() {
  if (generating)
    throw Error("The phone AI is busy. Wait for the current reply.");
  generating = true;
  let context: Awaited<ReturnType<typeof initLlama>> | undefined;
  try {
    await prepareModel();
    context = await initLlama({
      model: modelPath,
      n_ctx: 1536,
      n_batch: 64,
      n_ubatch: 64,
      n_threads: 4,
      n_gpu_layers: 0,
      n_parallel: 1,
      use_mmap: true,
    });
  } finally {
    try {
      await context?.release();
    } finally {
      generating = false;
    }
  }
}

export async function generateRecipe(
  foods: Food[],
  diet: string,
  requestText = "",
  servings = 1,
  allergies: string[] = [],
  excludeTitles: string[] = [],
) {
  return tidyQuantities(
    await buildRecipe(foods, diet, requestText, servings, allergies, excludeTitles),
  );
}

function daysText(food: Food) {
  const left = daysLeft(food.expires);
  return left === 0 ? "expires today" : left === 1 ? "1 day left" : left + " days left";
}

// Online recipe (Gemini). Returns undefined on any failure so offline guides take over.
// Gemini is asked twice before falling back, because a busy model or an odd answer is usually fixed by a retry.
async function onlineRecipe(...args: Parameters<typeof onlineRecipeOnce>) {
  return (await onlineRecipeOnce(...args)) || (await onlineRecipeOnce(...args));
}

// Why the last online recipe attempt failed; shown with the phone-AI fallback and in the log.
export let lastOnlineRecipeError = "";
function fail(reason: string) {
  lastOnlineRecipeError = /UnknownHost|resolve host|Network request failed|fetch failed|network/i.test(reason)
    ? "📴 no internet connection"
    : /aborted|timeout/i.test(reason)
      ? "the internet was too slow"
      : reason.slice(0, 160);
  console.warn("[FridgeChef] Online recipe not used: " + lastOnlineRecipeError);
  return undefined;
}

async function onlineRecipeOnce(
  available: Food[],
  request: string,
  requested: string,
  servings: number,
  diet: string,
  allergies: string[],
  excludeTitles: string[],
) {
  try {
    lastOnlineRecipeError = "";
    if (!(await onlineAIReady())) return fail("Online AI is off, has no key, or is paused after an error");
    const answer = await askOnlineAI({
      json: true,
      temperature: 0.5,
      system:
        "You are FridgeChef, a practical home-cooking assistant. Create ONE realistic recipe. " +
        (requested
          ? `The recipe MUST use ${requested} as a main ingredient. `
          : "If the request names a dish or food, make that dish. Otherwise combine several of the user's foods into one sensible dish, prioritising the foods with the fewest days left. Do not force foods that do not belong together. ") +
        "Common basics (oil, salt, pepper, water, garlic, onion, spices) may be added. Respect the dietary preferences and NEVER use an allergy ingredient. " +
        "Return ONLY a JSON object: {\"title\": string, \"ingredients\": string[], \"steps\": string[]}. " +
        "Every ingredient MUST start with a number, then a unit if needed, then the food, e.g. \"200 g rice\", \"2 eggs\", \"1 garlic clove\", \"1 pinch salt\" (never 'to taste' or 'as needed'). " +
        "Quantities are for the requested number of servings. Give 4-8 clear steps with cooking times or doneness cues, and cook meat, eggs and fish thoroughly.",
      turns: [
        {
          role: "user",
          text: JSON.stringify({
            request: request.slice(0, 200),
            servings,
            fridgeFoods: available.slice(0, 25).map((food) => ({
              name: food.name.slice(0, 50),
              quantity: food.quantity.slice(0, 24),
              freshness: daysText(food),
            })),
            dietaryPreferences: diet.slice(0, 120),
            allergies: allergies.slice(0, 10),
            avoidRecipeTitles: excludeTitles.slice(0, 5),
          }),
        },
      ],
    });
    const recipe = parseRecipeOutput(tidyOnlineRecipe(answer));
    if (excludeTitles.some((title) => title.toLowerCase() === recipe.title.toLowerCase())) return fail("same recipe as before");
    if (requested && !recipe.ingredients.some((item) => (" " + ingredientName(item) + " ").includes(" " + requested + " ")))
      return fail("recipe did not use " + requested);
    if (allergies.some((term) => term.trim() && recipe.ingredients.some((item) =>
      (" " + ingredientName(item) + " ").includes(" " + ingredientName(term) + " "))))
      return fail("recipe contained an allergy ingredient");
    const missing = recipeMissing(recipe.ingredients, available.map((food) => food.name));
    return recipe.title + "\nServings: " + servings +
      "\n\nCreated by online AI (Gemini) from your fridge foods · check amounts, cooking times, allergies and package instructions before cooking." +
      "\n\nIngredients\n" + recipe.ingredients.map((item) => "• " + item).join("\n") +
      "\n\nCooking steps\n" + recipe.steps.map((step, index) => `${index + 1}. ${step}`).join("\n") +
      "\n\nMissing ingredients\n" + (missing.join(", ") || "None");
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

export function cleanDiet(diet: string) {
  return diet
    .split(/\s*,\s*/)
    .filter((part) => part.trim() && !/\b(?:recip\w*|recep\w*|cook|make|dish|dinner|lunch|breakfast)\b/i.test(part))
    .join(", ");
}

async function buildRecipe(
  foods: Food[],
  rawDiet: string,
  requestText = "",
  servings = 1,
  allergies: string[] = [],
  excludeTitles: string[] = [],
) {
  validateServings(servings);
  // Text like "Tomato recepie" typed into the diet box is a request, not a diet rule.
  const diet = cleanDiet(rawDiet);
  const requested = requestedRecipeIngredient(requestText);
  const available = foods
    .filter((food) => daysLeft(food.expires) >= 0)
    .sort((a, b) => a.expires.localeCompare(b.expires));
  if (!available.length && !requested)
    throw Error("Add at least one unexpired food to your fridge first.");
  if (!requested) {
    // "What can I cook?" → a recipe that combines several fridge foods, when online.
    const online = await onlineRecipe(available, requestText, "", servings, diet, allergies, excludeTitles);
    if (online) return online;
  }
  // A diet the offline guides don't know must not stop Gemini or the recipe database from answering.
  let allGuides: ReturnType<typeof cookingGuides> = [];
  try {
    allGuides = cookingGuides(
      servings,
      [...available.map((food) => food.name), ...(requested ? [requested] : [])],
      diet,
      allergies,
    );
  } catch (error) {
    if (!requested || !/support vegetarian|Offline recipe guides|restrictions need manual/i.test(String(error)))
      throw error;
  }
  const guides = allGuides.filter((guide) => !excludeTitles.includes(guide.title) &&
    (!requested || guide.ingredients.some((item) => (" " + ingredientName(item) + " ").includes(" " + requested + " "))));
  if (!guides.length && !requested)
    throw Error(
      "No kitchen guide matches these foods and preferences yet. Supported starting ingredients include potatoes, eggs, carrots, pasta with tomatoes, or banana with yogurt. Add a matching food or review your preferences.",
    );
  if (!guides.length && requested)
    return generateFlexibleRecipe(available, requestText, requested, servings, diet, allergies);
  if (generating) throw Error("A recipe is already being created.");
  generating = true;
  const job: NonNullable<typeof activeChat> = {
    stopped: false,
    timedOut: false,
  };
  activeChat = job;
  const deadline = setTimeout(() => {
    job.stopped = true;
    job.timedOut = true;
    void job.context?.stopCompletion().catch(() => {});
  }, 90000);
  let context: Awaited<ReturnType<typeof initLlama>> | undefined;
  try {
    const words = requestText.toLowerCase().match(/[a-z]+/g) || [];
    const ranked = [...guides].sort((a, b) => {
      const points = (guide: typeof a) =>
        available.reduce(
          (sum, food, index) =>
            sum +
            (guide.ingredients.some(
              (item) =>
                !/\bwater\b/i.test(item) &&
                recipeMissing([item], [food.name]).length === 0,
            )
              ? 15 - Math.min(index, 14)
              : 0),
          0,
        ) +
        words.filter(
          (word) =>
            word.length > 2 &&
            (guide.title + " " + guide.ingredients.join(" "))
              .toLowerCase()
              .includes(word),
        ).length *
          20 -
        // Prefer guides you can cook now over ones that need a shopping trip.
        recipeMissing(guide.ingredients, available.map((food) => food.name)).length * 4;
      return points(b) - points(a);
    });
    // Deterministic choice: most fridge foods used, soonest-expiring foods weighted highest.
    const chosen = ranked[0];
    const source =
      "Offline kitchen guide · chosen to use your soonest-expiring foods. Quantities and cooking instructions come from a built-in guide, scaled to your servings.";
    if (job.stopped)
      throw Error(
        job.timedOut
          ? "The phone AI took too long. Please retry."
          : "Reply stopped. You can retry when ready.",
      );
    const missing = recipeMissing(
      chosen.ingredients,
      available.map((food) => food.name),
    );
    return (
      chosen.title +
      "\nServings: " +
      servings +
      "\n\n" +
      source +
      "\nGuide quantities are recipe estimates. Check available amounts, dietary suitability and package instructions. Guide coverage is limited; this suggestion may not match a specific requested dish." +
      "\n\nIngredients\n" +
      chosen.ingredients.map((item) => "• " + item).join("\n") +
      "\n\nCooking steps\n" +
      chosen.steps.map((step, index) => index + 1 + ". " + step).join("\n") +
      "\n\nMissing ingredients\n" +
      (missing.join(", ") || "None")
    );
  } finally {
    clearTimeout(deadline);
    if (activeChat === job) activeChat = undefined;
    try {
      await context?.release();
    } finally {
      generating = false;
    }
  }
}

async function generateFlexibleRecipe(
  available: Food[],
  request: string,
  requested: string,
  servings: number,
  diet: string,
  allergies: string[],
) {
  if (generating) throw Error("A recipe is already being created.");
  const viaGemini = await onlineRecipe(available, request, requested, servings, diet, allergies, []);
  if (viaGemini) return viaGemini;
  const vegetable = vegetableGuide(requested, servings, available.map((food) => food.name), diet, allergies);
  if (!diet.trim() && allergies.length === 0) {
    try {
      const online = await findOnlineRecipe(requested, available.map((food) => food.name));
      // Prefer a focused vegetable side over a meal where the requested vegetable
      // only appears as a minor ingredient (for example pork chops with zucchini).
      if (online && (!vegetable || online.toLowerCase().startsWith(requested.toLowerCase()))) return online;
    } catch {
      // The offline model remains available if the phone has no internet.
    }
  }
  if (vegetable) return vegetable;
  generating = true;
  const job: NonNullable<typeof activeChat> = { stopped: false, timedOut: false };
  activeChat = job;
  const deadline = setTimeout(() => {
    job.stopped = true;
    job.timedOut = true;
    void job.context?.stopCompletion().catch(() => {});
  }, 90000);
  let context: Awaited<ReturnType<typeof initLlama>> | undefined;
  try {
    await prepareModel();
    context = await initLlama({
      model: modelPath, n_ctx: 2048, n_batch: 64, n_ubatch: 64,
      n_threads: 4, n_gpu_layers: 0, n_parallel: 1, use_mmap: true,
    });
    job.context = context;
    if (job.stopped) throw Error("Recipe request stopped.");
    const result = await context.completion({
      messages: [
        { role: "system", content:
          "Create a practical recipe for the requested main ingredient. It MUST appear in the ingredient list. Return ONLY one JSON object with title, ingredients (strings each starting with a positive numeric quantity), and steps (at least 3 detailed strings covering prep, cooking with time or doneness, and serving). Give realistic quantities for the serving count. Do not claim missing food is already in the fridge. Respect allergies and dietary preferences. Do not invent unsafe handling instructions. /no_think" },
        { role: "user", content: JSON.stringify({
          request: request.slice(0, 160), requiredIngredient: requested,
          servings, availableFoods: available.slice(0, 12).map((f) => f.name),
          diet: diet.slice(0, 80), allergies: allergies.slice(0, 8),
        }) },
      ],
      enable_thinking: false,
      reasoning_format: "none",
      n_predict: 600,
      temperature: 0.15,
      stop: ["<|im_end|>", "<|endoftext|>"],
      response_format: { type: "json_schema", json_schema: { schema: {
        type: "object",
        properties: {
          title: { type: "string" },
          ingredients: { type: "array", items: { type: "string" } },
          steps: { type: "array", items: { type: "string" } },
        },
        required: ["title", "ingredients", "steps"],
      } } },
    });
    if (job.stopped) throw Error(job.timedOut ? "The phone AI took too long. Please retry." : "Recipe request stopped.");
    let recipe;
    try {
      recipe = parseRecipeOutput(result.text);
    } catch {
      const corrected = await context.completion({
        messages: [
          { role: "system", content:
            "Return one JSON object only. Each ingredient string MUST begin with a positive number and unit, for example '150 g lentils', '400 ml water', '1 onion'. Include at least three distinct detailed steps with cooking time or doneness. The required main food must be present. /no_think" },
          { role: "user", content: JSON.stringify({ requested, servings, request: request.slice(0, 120),
            previousInvalidAnswer: result.text.slice(0, 500) }) },
        ],
        enable_thinking: false, reasoning_format: "none", n_predict: 600,
        temperature: 0, stop: ["<|im_end|>", "<|endoftext|>"],
        response_format: { type: "json_schema", json_schema: { schema: {
          type: "object", properties: {
            title: { type: "string" },
            ingredients: { type: "array", items: { type: "string" } },
            steps: { type: "array", items: { type: "string" } },
          }, required: ["title", "ingredients", "steps"],
        } } },
      });
      if (job.stopped) throw Error(job.timedOut ? "The phone AI took too long. Please retry." : "Recipe request stopped.");
      try {
        recipe = parseRecipeOutput(corrected.text);
      } catch {
        throw Error(`I couldn't make a dependable ${requested} recipe on this phone. Try a simpler request or choose a built-in kitchen guide.`);
      }
    }
    if (!recipe.ingredients.some((item) => (" " + ingredientName(item) + " ").includes(" " + requested + " ")))
      throw Error(`I could not make a recipe using ${requested}. Try a more specific request.`);
    if (allergies.some((term) => recipe.ingredients.some((item) =>
      (" " + ingredientName(item) + " ").includes(" " + ingredientName(term) + " "))))
      throw Error("The generated recipe included a profile allergy ingredient. No recipe was shown.");
    const missing = recipeMissing(recipe.ingredients, available.map((food) => food.name));
    return recipe.title + "\nServings: " + servings +
      "\n\nAI-generated recipe (phone AI" + (lastOnlineRecipeError ? "; online AI not used: " + lastOnlineRecipeError : "") + ") · review amounts, cooking instructions and dietary suitability before use." +
      "\n\nIngredients\n" + recipe.ingredients.map((item) => "• " + item).join("\n") +
      "\n\nCooking steps\n" + recipe.steps.map((step, index) => `${index + 1}. ${step}`).join("\n") +
      "\n\nMissing ingredients\n" + (missing.join(", ") || "None");
  } finally {
    clearTimeout(deadline);
    if (activeChat === job) activeChat = undefined;
    try { await context?.release(); } finally { generating = false; }
  }
}

// Read-only conversation. This function has no inventory or storage mutation tools.
export async function answerFridgeChat(
  foods: Food[],
  allergies: string[],
  diet: string,
  history: ChatMessage[],
  message: string,
) {
  if (generating)
    throw Error("The phone AI is busy. Wait for the current reply.");
  if (!message.trim() || message.length > 500)
    throw Error("Enter a question of up to 500 characters.");
  try {
    if (await onlineAIReady()) {
      const online = await askOnlineAI({
        temperature: 0.4,
        system:
          "You are FridgeChef, a friendly cooking and food-storage assistant inside a fridge-tracking app. " +
          "Answer the latest question directly and accurately in plain language (usually 2-8 sentences or a short list). " +
          "Use the saved inventory when relevant and say clearly when something is missing. You cannot change saved data: only if the user asks you to add, edit or remove food, tell them to use the app's Add tab or tap the item. Do not add notes about this otherwise. " +
          "For food-safety questions give standard general guidance (storage temperatures, signs of spoilage, 'when in doubt, throw it out') and remind the user to follow the product label; never claim a specific food is safe based only on its date. " +
          "Respect dietary preferences and allergies. If you are unsure, say so.\n" +
          "Today: " + new Date().toISOString().slice(0, 10) + "\nSaved data: " +
          fridgeChatContext(foods, allergies, diet, 30),
        turns: [
          ...history
            .filter((item) => item.kind !== "error")
            .slice(-8)
            .map((item) => ({ role: item.role, text: item.text.slice(0, 1500) })),
          { role: "user" as const, text: message.trim() },
        ],
      });
      if (!weakChatAnswer(online, message)) return online.slice(0, 5000);
    }
  } catch {
    // No internet, quota reached or key problem: use the phone model below.
  }
  if (generating)
    throw Error("The phone AI is busy. Wait for the current reply.");
  generating = true;
  const job: NonNullable<typeof activeChat> = {
    stopped: false,
    timedOut: false,
  };
  activeChat = job;
  const deadline = setTimeout(() => {
    job.stopped = true;
    job.timedOut = true;
    void job.context?.stopCompletion().catch(() => {});
  }, 90000);
  let context: Awaited<ReturnType<typeof initLlama>> | undefined;
  try {
    await prepareModel();
    context = await initLlama({
      model: modelPath,
      n_ctx: 2048,
      n_batch: 64,
      n_ubatch: 64,
      n_threads: 4,
      n_gpu_layers: 0,
      n_parallel: 1,
      use_mmap: true,
    });
    job.context = context;
    if (job.stopped)
      throw Error(
        job.timedOut
          ? "The phone AI took too long. Try a shorter question."
          : "Reply stopped. You can retry when ready.",
      );
    const result = await context.completion({
      messages: [
        {
          role: "system",
          content:
            "You are FridgeChef, a concise cooking assistant. Answer the latest question first, using recent chat for follow-ups. Use saved inventory only when relevant; say clearly when an ingredient is missing. Give a concrete substitution with a suitable amount only when reliable. Do not claim to edit saved data. Never invent an expiry date or say food is safe from its date alone. For a full recipe, direct the user to the built-in kitchen guides. Check labels for allergies. If uncertain, say so and offer a useful next step. Keep the answer to 2-5 short sentences. /no_think\n" +
            fridgeChatContext(foods.slice(0, 6), allergies, diet),
        },
        ...history
          .filter((item) => item.kind !== "error")
          .slice(-4)
          .map((item) => ({
            role: item.role,
            content: item.text.slice(0, 240),
          })),
        { role: "user", content: message.trim() },
      ],
      enable_thinking: false,
      reasoning_format: "none",
      n_predict: 280,
      temperature: 0.2,
      stop: ["<|im_end|>", "<|endoftext|>"],
    });
    if (job.stopped)
      throw Error(
        job.timedOut
          ? "The phone AI took too long. Try a shorter question."
          : "Reply stopped. You can retry when ready.",
      );
    let answer = "";
    try { answer = cleanChatAnswer(result.text); } catch { /* Retry once with a shorter prompt. */ }
    if (!weakChatAnswer(answer, message)) return answer;
    if (job.stopped) throw Error("Reply stopped. You can retry when ready.");
    const retry = await context.completion({
      messages: [
        { role: "system", content:
          "Answer the user's exact cooking question in 2–4 useful sentences. Name the requested food or cooking term. Use saved foods only when relevant. If you do not know a fact, say what to check. Do not invent dates, safety claims or inventory changes. /no_think\n" +
          fridgeChatContext(foods.slice(0, 6), allergies, diet) },
        { role: "user", content: message.trim() },
      ],
      enable_thinking: false,
      reasoning_format: "none",
      n_predict: 220,
      temperature: 0.1,
      stop: ["<|im_end|>", "<|endoftext|>"],
    });
    if (job.stopped) throw Error(job.timedOut ? "The phone AI took too long. Try a shorter question." : "Reply stopped. You can retry when ready.");
    answer = cleanChatAnswer(retry.text);
    if (weakChatAnswer(answer, message))
      throw Error("The phone model could not give a useful answer. Try a more specific question.");
    return answer;
  } finally {
    clearTimeout(deadline);
    if (activeChat === job) activeChat = undefined;
    try {
      await context?.release();
    } finally {
      generating = false;
    }
  }
}

export type LabelResult = {
  name: string;
  ingredients: string;
  expires: string;
  quantityText: string;
  allergens: string;
  source: string;
};

function plausibleExpiry(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const left = daysLeft(value);
  return Number.isFinite(left) && left > -730 && left < 3650 ? value : "";
}

// Reads a food label photo. The phone's text recognition always runs (offline); when online,
// Gemini also reads the photo, which copes far better with curved packs, glare and small print.
export async function readLabel(photoUri: string, base64?: string): Promise<LabelResult> {
  let ocrText = "";
  try {
    ocrText = (await TextRecognition.recognize(photoUri)).text || "";
  } catch {
    ocrText = "";
  }
  const offline = parseFoodLabel(ocrText);
  if (base64 && (await onlineAIReady().catch(() => false))) {
    try {
      const answer = await askOnlineAI({
        json: true,
        temperature: 0,
        timeoutMs: 30000,
        images: [{ mimeType: "image/jpeg", base64: base64.replace(/^data:[^,]+,/, "").replace(/\s+/g, "") }],
        system:
          "You read food package labels for a fridge inventory app. Look at the photo and return ONLY JSON: " +
          '{"name": string, "ingredients": string, "expiry": string, "quantity": string, "allergens": string}. ' +
          "name: short product name with brand (e.g. \"Amul Taaza Toned Milk\"). ingredients: the ingredient list as printed, or \"\". " +
          "expiry: the use-by / best-before / expiry date as YYYY-MM-DD. Labels in India and Europe write dates day-first (DD/MM/YY). " +
          "If only month and year are given, use the last day of that month. If the label says 'best before N months from manufacture/packing', add N months to the packed/manufactured date. " +
          "If there is no readable expiry date, use \"\" — never guess. quantity: net weight or volume such as \"500 g\" or \"1 L\", or \"\". allergens: allergens declared on the label, or \"\". " +
          "Today is " + new Date().toISOString().slice(0, 10) + ".",
        turns: [
          {
            role: "user",
            text: "Read this food label." + (ocrText ? " Text recognised on the phone (may contain errors):\n" + ocrText.slice(0, 1500) : ""),
          },
        ],
      });
      const start = answer.indexOf("{"), end = answer.lastIndexOf("}");
      const value = JSON.parse(answer.slice(start, end + 1));
      const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
      const result: LabelResult = {
        name: text(value.name, 80) || offline.name,
        ingredients: text(value.ingredients, 500) || offline.ingredients,
        expires: plausibleExpiry(value.expiry) || offline.expires,
        quantityText: text(value.quantity, 30),
        allergens: text(value.allergens, 200),
        source: "Read by Gemini (online)",
      };
      if (result.name || result.expires) return result;
    } catch {
      // Fall back to the phone's own reading below.
    }
  }
  if (!ocrText.trim())
    throw Error("No readable text found. Move closer, hold the phone steady and avoid glare.");
  return { ...offline, quantityText: "", allergens: "", source: "Read on this phone (offline)" };
}

export async function testOfflineLabelReader() {
  const path = RNFS.CachesDirectoryPath + "/fridgechef-test-label.png";
  await RNFS.copyFileAssets("fridgechef-test-label.png", path);
  try {
    return await readLabel("file://" + path);
  } finally {
    await RNFS.unlink(path).catch(() => {});
  }
}

export type ReceiptItem = {
  name: string;
  quantity: string;
  price: number;
  days: number;
  location: "Fridge" | "Freezer" | "Pantry";
};

// Reads a shopping receipt photo with Gemini and returns the food lines with typical shelf lives.
export async function readReceipt(base64: string): Promise<ReceiptItem[]> {
  if (!(await onlineAIReady().catch(() => false)))
    throw Error("Receipt scanning needs internet and Online AI turned on (Chat → Online AI).");
  const answer = await askOnlineAI({
    json: true,
    temperature: 0,
    timeoutMs: 40000,
    images: [{ mimeType: "image/jpeg", base64: base64.replace(/^data:[^,]+,/, "").replace(/\s+/g, "") }],
    system:
      "You read supermarket receipts for a fridge inventory app. Return ONLY JSON: " +
      '{"items": [{"name": string, "quantity": string, "price": number, "days": number, "location": "Fridge" | "Freezer" | "Pantry"}]}. ' +
      "Include only food and drink lines. Skip bags, household or cosmetic products, discounts, deposits, taxes, totals, payment and loyalty lines. " +
      "name: a clear everyday name with brand, expanding receipt abbreviations (e.g. \"AMUL TAAZA 500ML\" → \"Amul Taaza Milk\", \"TOM CHERRY\" → \"Cherry tomatoes\"). " +
      "quantity: count or size such as \"500 ml\", \"1 kg\", \"6\" or \"1\". price: the line's final price as a number (no currency). " +
      "days: typical unopened shelf life in days from purchase for that kind of food (milk 5, fresh meat 2, bread 4, yogurt 10, fruit and vegetables 5-7, cheese 21, eggs 21, dry pantry goods 180, canned 365, frozen food 90). " +
      "location: where it should be stored. If the photo is not a receipt or nothing is readable, return {\"items\": []}.",
    turns: [{ role: "user", text: "Read the food items on this receipt." }],
  });
  const start = answer.indexOf("{"), end = answer.lastIndexOf("}");
  const value = JSON.parse(answer.slice(start, end + 1));
  const items: ReceiptItem[] = [];
  for (const raw of Array.isArray(value?.items) ? value.items : []) {
    const name = typeof raw?.name === "string" ? raw.name.trim().slice(0, 60) : "";
    if (!name) continue;
    const price = Number(raw.price);
    const days = Math.round(Number(raw.days));
    items.push({
      name,
      quantity: typeof raw.quantity === "string" && raw.quantity.trim() ? raw.quantity.trim().slice(0, 20) : "1",
      price: Number.isFinite(price) && price >= 0 && price < 100000 ? Math.round(price * 100) / 100 : 0,
      days: Number.isFinite(days) && days >= 1 && days <= 730 ? days : 7,
      location: raw.location === "Freezer" || raw.location === "Pantry" ? raw.location : "Fridge",
    });
  }
  if (!items.length) throw Error("No food items found. Photograph the whole receipt flat, in good light.");
  return items.slice(0, 40);
}
