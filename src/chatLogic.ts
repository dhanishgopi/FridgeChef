import type { Food } from "./core";
export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: number;
  kind?: "recipe" | "text" | "error";
};
export const CHAT_LIMIT = 40;
export function validateChat(value: unknown): ChatMessage[] {
  if (
    !Array.isArray(value) ||
    value.some(
      (m) =>
        !m ||
        typeof m.id !== "string" ||
        !["user", "assistant"].includes(m.role) ||
        typeof m.text !== "string" ||
        !m.text.trim() ||
        m.text.length > 6000 ||
        !Number.isFinite(m.createdAt) ||
        (m.kind !== undefined && !["recipe", "text", "error"].includes(m.kind)),
    )
  )
    throw Error(
      "Chat history could not be read. Your saved history has been retained.",
    );
  return value.slice(-CHAT_LIMIT);
}
export function chatServings(text: string, fallback = 1) {
  const match =
    text
      .toLowerCase()
      .match(
        /\b(?:for|serves?|servings?[: ]*)\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/,
      ) ||
    text
      .toLowerCase()
      .match(
        /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:people|persons?|servings?)\b/,
      );
  if (!match) return fallback;
  const words = [
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
  ];
  const count = /^\d+$/.test(match[1])
    ? Number(match[1])
    : words.indexOf(match[1]) + 1;
  if (count < 1 || count > 12) throw Error("Choose between 1 and 12 servings.");
  return count;
}
export function chatIntent(
  text: string,
  hasRecipe: boolean,
): "scale" | "recipe" | "change" | "question" {
  if (
    /\b(add|remove|delete|discard|save|buy|mark|update|change)\b.*\b(fridge|inventory|shopping|food|eggs|items?|recipe|meal plan)\b/i.test(
      text,
    )
  )
    return "change";
  if (
    /\b(explain|meaning|substitution|substitute|replace)\b|what does/i.test(
      text,
    )
  )
    return "question";
  if (
    hasRecipe &&
    /\b(for\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)|servings?|people|persons?)\b/i.test(
      text,
    ) &&
    !/\b(without|another|different|instead)\b/i.test(text)
  )
    return "scale";
  if (
    /\b(cook|cooking|make|prepare|recipes?|recepies?|recipies?|meals?|dinner|lunch|breakfast|dish|another|different|something to eat|meal idea)\b/i.test(text) &&
    !/\b(what does|how do i|explain|meaning)\b/i.test(text)
  )
    return "recipe";
  if (/\b(suggest|give me|ideas? for|what can i do with)\b.*\b(with|using|for)\s+\w+/i.test(text))
    return "recipe";
  return "question";
}
export function fridgeChatContext(
  foods: Food[],
  allergies: string[],
  diet: string,
  limit = 10,
) {
  return JSON.stringify({
    inventory: foods.slice(0, limit).map((f) => ({
      name: f.name.slice(0, 45),
      quantity: f.quantity.slice(0, 20),
      expiry: f.expires,
    })),
    allergies: allergies.slice(0, 8).map((x) => x.slice(0, 30)),
    dietaryPreferences: diet.slice(0, 120),
  });
}
export function cleanChatAnswer(text: string) {
  const answer = (
    text.includes("</think>")
      ? text.slice(text.lastIndexOf("</think>") + 8)
      : text.replace(/<think>[\s\S]*/, "")
  )
    .replace(/<\|[^>]*\|>/g, "")
    .trim();
  if (!answer || /^(?:sorry|i cannot|i can't|as an ai)[\s\S]{0,50}$/i.test(answer))
    throw Error(
      "The phone model did not finish a reply. Please try a shorter question.",
    );
  return answer.slice(0, 3000);
}

export function weakChatAnswer(answer: string, question: string) {
  const plain = answer.trim().toLowerCase().replace(/[.!?\s]+$/g, "");
  const asked = question.trim().toLowerCase().replace(/[.!?\s]+$/g, "");
  return (
    plain.length < 24 ||
    plain === asked ||
    /^(?:i can help with that|please provide more details|that's a great question|i don't know|i am not sure)$/.test(plain)
  );
}

// Answer inventory facts from saved data, rather than asking a small model to infer them.
export function quickChatReply(
  text: string,
  foods: Food[],
  now = new Date(),
): string | undefined {
  const q = text.trim().toLowerCase();
  if (/\bhow many (?:foods?|items?|products?)\b/.test(q))
    return `You have ${foods.length} saved food records. Each record has its own quantity; this count is not the total weight or number of pieces.`;
  if (/\b(calories|nutrition|nutritional|protein|carbs)\b/.test(q))
    return "I don't have verified nutritional values for your saved foods. Check the product's nutrition label for calories and nutrients, and use the actual portion amount. I shouldn't guess nutritional totals from a food name.";
  if (/^(hi|hello|hey|good morning|good evening)[!. ]*$/.test(q))
    return "Hello! I can check your fridge, find food to use soon, suggest a kitchen guide, adjust servings or explain cooking terms. What would you like help with?";
  if (/^(thanks|thank you|ok|okay)[!. ]*$/.test(q))
    return "You're welcome. Ask me about your food, a meal idea or a cooking term whenever you need help.";
  if (/\b(help|what can you do|how (?:do i|to) use (?:this|the) app)\b/.test(q))
    return "I can list your food, show what's expiring, suggest a supported recipe and adjust its servings. Try: What is in my fridge? What should I use soon? What can I cook? Make it for two people. General questions use the local AI and may take longer. Use Add, Edit or the confirmation buttons to change saved data.";
  if (/\b(can i eat|safe to eat|is it safe|food poisoning)\b/.test(q))
    return "I can't determine whether food is safe to eat from a chat or a saved date. Review the original product label and storage instructions. My expiry reminders are planning aids, not food-safety assessments.";
  if (/\b(?:replace|substitute|instead of|alternative to|swap(?: out)?)\b.*\byogurt\b|\bwhat can i use\b.*\byogurt\b/.test(q))
    return "For a cool dip or topping, try an unsweetened plant-based yogurt. For a creamy sauce, sour cream can work if dairy is suitable. Milk is thinner and usually is not a direct 1:1 substitute. The best choice depends on the dish; tell me what you're making. Check ingredient labels for allergies.";
  if (/\bwhat (?:does|is)\s+(?:a\s+)?simmer|\bexplain simmer/.test(q))
    return "Simmer means heating a liquid gently so small bubbles rise occasionally, below a vigorous rolling boil. Adjust the heat to keep it gently bubbling and follow the recipe's time and doneness instructions.";
  if (/\bwhat (?:does|is)\s+(?:a\s+)?(?:dice|dicing)|\bexplain dicing/.test(q))
    return "Dicing means cutting food into small, roughly even cubes. Similar-sized pieces cook more evenly. Use the size specified in your recipe.";
  const inventory =
    /\b(what (?:food|foods|items|ingredients).*(?:have|fridge)|what(?:'s| is) in my (?:fridge|pantry|freezer)|list (?:my |the )?(?:food|fridge|inventory)|show (?:my |the )?(?:food|fridge|inventory))\b/.test(
      q,
    );
  const expiry =
    /\b(expir(?:e|es|ed|ing|y)|use (?:first|soon)|use up)\b/.test(q) &&
    !/\b(cook|recipe|meal|dish)\b/.test(q);
  if (!inventory && !expiry) return;
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const left = (value: string) => {
    const [y, m, d] = value.split("-").map(Number);
    return (Date.UTC(y, m - 1, d) - day(now)) / 86400000;
  };
  const sorted = [...foods].sort((a, b) => a.expires.localeCompare(b.expires));
  const expired = /\bexpired\b/.test(q);
  const selected = inventory
    ? sorted
    : sorted.filter((f) =>
        expired
          ? left(f.expires) < 0
          : left(f.expires) >= 0 && left(f.expires) <= 2,
      );
  if (!selected.length)
    return inventory
      ? "Your inventory is empty. Add food using the Add tab, then ask me for meal ideas."
      : expired
        ? "No saved foods have a date before today. Dates alone do not establish food safety."
        : "No saved foods are dated today or within the next two days. You can still ask for a recipe using your current inventory.";
  return (
    (inventory
      ? "Your saved food:"
      : expired
        ? "Saved foods dated before today:"
        : "Use-soon list (today through the next two days):") +
    "\n" +
    selected
      .slice(0, 15)
      .map(
        (f) =>
          `• ${f.name.slice(0, 60)} — ${f.quantity.slice(0, 24)} · ${f.location || "Fridge"} · ${f.expires}`,
      )
      .join("\n") +
    (selected.length > 15
      ? `\nAnd ${selected.length - 15} more items in the Fridge tab.`
      : "") +
    (expiry ? "\nCheck the original label and storage instructions." : "")
  );
}

export function chatFailureReply(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/I couldn't make a dependable|I could not make a recipe using/i.test(message))
    return message;
  if (/No kitchen guide|No different guide/i.test(message))
    return "I couldn't find a dependable recipe for that request. Try naming one main food, such as mushrooms, lentils, potatoes, eggs or tomatoes. If your phone has internet, other foods may be available from the recipe database. I won't substitute an unrelated dish.";
  if (/support vegetarian|restrictions need manual/i.test(message))
    return "Offline, the recipe guides only understand vegetarian, vegan, dairy-free and gluten-free in the Diet box. Clear the Diet box or connect to the internet, and type the dish (for example \"rabbit stew\") in the message box.";
  if (/unexpired food/i.test(message))
    return "I need at least one food dated today or later to suggest a guide. Add food in the Add tab, or ask what is in your fridge. I haven't changed any saved items.";
  if (/serving count|between 1 and 12|Choose.*serving/i.test(message))
    return "Please choose 1–12 servings, for example: Make it for two people.";
  return undefined;
}
