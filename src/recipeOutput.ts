export type RecipeOutput = {
  title: string;
  ingredients: string[];
  steps: string[];
  missing: string[];
};

// Require usable amounts before a recipe can be displayed or scaled.
export function parseRecipeOutput(text: string): RecipeOutput {
  const answer = text.includes("</think>")
    ? text.slice(text.lastIndexOf("</think>") + 8)
    : text;
  const start = answer.indexOf("{"),
    end = answer.lastIndexOf("}");
  if (start < 0 || end < start)
    throw Error("The phone model did not finish a recipe.");
  const value = JSON.parse(answer.slice(start, end + 1));
  const list = (items: unknown, minimum: number): items is string[] =>
    Array.isArray(items) &&
    items.length >= minimum &&
    items.every((item) => typeof item === "string" && item.trim());
  if (
    typeof value.title !== "string" ||
    !value.title.trim() ||
    !list(value.ingredients, 1) ||
    !list(value.steps, 3)
  )
    throw Error(
      "The recipe needs ingredients and at least three complete cooking steps.",
    );
  for (const ingredient of value.ingredients) {
    const amount = ingredient
      .trim()
      .match(/^(\d+(?:\.\d+)?)(?:\/(\d+))?\s+(.+)$/);
    if (
      !amount ||
      Number(amount[1]) <= 0 ||
      (amount[2] && Number(amount[2]) <= 0) ||
      /\b(quantity|unknown|unspecified|as needed|to taste)\b/i.test(ingredient)
    )
      throw Error(
        "Every ingredient must start with a positive quantity and a food name, for example 200 g potatoes.",
      );
  }
  const steps = value.steps.map((step: string) =>
    step.trim().replace(/^\d+[.)]\s*/, ""),
  );
  if (
    steps.some((step: string) => step.length < 25) ||
    steps.join(" ").length < 160 ||
    new Set(steps.map((step: string) => step.toLowerCase())).size !==
      steps.length ||
    !steps.some((step: string) =>
      /\b(minute|minutes|min|mins|oven|tender|boil|simmer|set|golden|cook|heat|no cooking)\b/i.test(
        step,
      ),
    )
  )
    throw Error(
      "Cooking steps need distinct preparation, cooking and serving instructions with a time or doneness cue.",
    );
  return {
    title: value.title.trim(),
    ingredients: value.ingredients.map((s: string) => s.trim()),
    steps,
    missing: [],
  };
}

const aliases: Record<string, string> = {
  potatoes: "potato",
  tomatoes: "tomato",
  eggs: "egg",
  onions: "onion",
  carrots: "carrot",
  yoghurt: "yogurt",
  bananas: "banana",
  apples: "apple",
  cucumbers: "cucumber",
  mushrooms: "mushroom",
  lentils: "lentil",
  peppers: "pepper",
  beans: "bean",
  chickpeas: "chickpea",
};
export function ingredientName(value: string) {
  return value
    .toLowerCase()
    .replace(/^\s*\d+(?:\.\d+)?(?:\/\d+)?\s+/, "")
    .replace(
      /^(?:g|kg|ml|l|tsp|tbsp|cups?|tablespoons?|teaspoons?|grams?|millilitres?|pieces?|medium|large|small)\s+/g,
      "",
    )
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => aliases[word] || word)
    .join(" ");
}

// The model cannot invent missing 'quantity' items; derive extras from its actual ingredient list.
export function recipeMissing(ingredients: string[], availableNames: string[]) {
  const available = availableNames.map(ingredientName);
  return ingredients.filter((item) => {
    const name = ingredientName(item);
    if (/^(?:water|tap water|drinking water)$/.test(name)) return false;
    return !available.some(
      (food) =>
        food &&
        (name === food ||
          (" " + name + " ").includes(" " + food + " ") ||
          (" " + food + " ").includes(" " + name + " ")),
    );
  });
}

// A labelled, deterministic fallback avoids showing malformed AI cooking instructions.
export function potatoGuide(
  servings: number,
  names: string[],
  diet: string,
  allergies: string[],
): RecipeOutput | undefined {
  if (
    !Number.isInteger(servings) ||
    servings < 1 ||
    servings > 12 ||
    !names.some((name) => /\bpotato(?:es)?\b/i.test(name))
  )
    return;
  // Do not guess how an unfamiliar medical/religious/custom restriction should be handled.
  if (
    diet.trim() &&
    !/^(vegetarian|vegan|dairy[- ]free|gluten[- ]free)$/i.test(diet.trim())
  )
    return;
  if (allergies.some((term) => /potato|water/i.test(term))) return;
  return {
    title: "Simple boiled potatoes",
    ingredients: [
      `${250 * servings} g potatoes`,
      `${1000 * servings} ml water`,
    ],
    steps: [
      "Wash the potatoes, peel if preferred, and cut into roughly 3 cm pieces so they cook evenly.",
      "Put the potatoes in a saucepan and add the measured water. Use a pan large enough to cover the pieces with water; add more water if needed.",
      "Bring to a boil, then lower the heat and simmer for 15–20 minutes, until a fork slides easily into the centre of the largest piece. Continue cooking if still firm.",
      "Turn off the heat and carefully drain using a colander. Allow steam to escape, then serve warm. This is a simple side dish; check that you have enough potatoes for the selected servings.",
    ],
    missing: [],
  };
}

export type CookingGuide = RecipeOutput & { id: string };
// Explicit food requests must not silently turn into an unrelated fridge recipe.
export function requestedRecipeIngredient(text: string) {
  const request = text.toLowerCase().replace(/\bwithout\s+[a-z-]+/g, "");
  const known = request.match(/\b(mushrooms?|potatoes?|tomatoes?|eggs?|carrots?|rice|pasta|bananas?|apples?|cucumbers?|chicken|beef|fish|lentils?|broccoli|cauliflower|zucchini|courgette|spinach|chickpeas?|tofu|beans?|onions?|peppers?)\b/);
  if (known) return ingredientName(known[1]);
  const phrase = request.match(/\b(?:quick|simple|easy|a|an)\s+([a-z-]+)\s+(?:recipe|recepie|recipie|dish)\b/) ||
    request.match(/\b([a-z-]+)\s+(?:recipe|recepie|recipie)\b/) ||
    request.match(/\b(?:recipe|recepie|recipie)\s+(?:for|with|using)\s+([a-z-]+)\b/) ||
    request.match(/\b(?:with|using)\s+(?:some\s+|my\s+|the\s+)?([a-z-]+(?:\s+[a-z-]+)?)\b/) ||
    request.match(/\b(?:make|cook|prepare)\s+(?:a\s+|some\s+)?([a-z-]+)\s+(?:soup|salad|curry|stir[- ]fry)\b/) ||
    request.match(/\b([a-z-]+)\s+(?:stew|curry|soup|salad|stir[- ]fry|roast|biryani|fry|pie|kebab|masala|sandwich|omelette)\b/);
  const candidate = phrase?.[1]?.trim() || "";
  return candidate && !/^(?:my|the|fridge|food|ingredients?|something|quick|simple|easy|another|different|what|i|have|it|them|anything|whatever|without|nothing|what i|what we)$/.test(candidate)
    ? ingredientName(candidate) : "";
}
export const noRestriction =
  /^(?:non[- ]?veg(?:etarian)?|nonveg|any|anything|none|no|nil|na|n\/a|normal|regular|no preference|no restrictions?|omnivore|everything|all|meat|chicken|fish|eggs?)$/;

// Gemini writes good recipes but not always in FridgeChef's strict format.
// Repair the common differences instead of throwing the whole recipe away.
export function tidyOnlineRecipe(text: string) {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  const value = JSON.parse(text.slice(start, end + 1));
  const fractions: Record<string, string> = { "½": "0.5", "¼": "0.25", "¾": "0.75", "⅓": "0.33", "⅔": "0.67", "⅛": "0.125" };
  const ingredients = (Array.isArray(value.ingredients) ? value.ingredients : [])
    .filter((item: unknown) => typeof item === "string" && item.trim())
    .map((item: string) => {
      let line = item.trim().replace(/^[-•*]\s*/, "");
      for (const [symbol, decimal] of Object.entries(fractions))
        line = line.replace(new RegExp("(\\d+)\\s*" + symbol), (_m, whole) => String(Number(whole) + Number(decimal))).replace(symbol, decimal);
      line = line.replace(/^(\d+)\s*-\s*\d+(?:\.\d+)?/, "$1").replace(/^a\s+(pinch|handful|dash)\b/i, "1 $1");
      line = line.replace(/,?\s*\b(?:to taste|as needed|as required|optional)\b/gi, "").trim();
      return /^\d/.test(line) ? line : /\b(salt|pepper|spice|masala|herb|coriander|chilli|oil)\b/i.test(line) ? "1 pinch " + line : "1 " + line;
    });
  const steps: string[] = [];
  for (const raw of Array.isArray(value.steps) ? value.steps : []) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const step = raw.trim().replace(/^\d+[.)]\s*/, "");
    if (steps.length && (step.length < 25 || steps[steps.length - 1].length < 25))
      steps[steps.length - 1] = steps[steps.length - 1].replace(/\.?$/, ". ") + step;
    else steps.push(step);
  }
  return JSON.stringify({ title: String(value.title || "").trim(), ingredients, steps });
}

export function cookingGuides(
  servings: number,
  names: string[],
  diet: string,
  allergies: string[],
): CookingGuide[] {
  if (!Number.isInteger(servings) || servings < 1 || servings > 12)
    throw Error("Choose a serving count from 1 to 12.");
  const requirements = diet
    .toLowerCase()
    .trim()
    .split(/\s*(?:,|\band\b)\s*/)
    .filter(Boolean)
    // "Non veg", "any", "none" etc. mean no restriction.
    .filter((value) => !noRestriction.test(value));
  const allowed =
    /^(?:vegetarian|vegan|dairy[- ]free|gluten[- ]free|no dairy|no gluten)$/;
  if (requirements.some((value) => !allowed.test(value)))
    throw Error(
      "Offline recipe guides support vegetarian, vegan, dairy-free and gluten-free diets. Connect to the internet (Online AI) for other diets, or clear the Diet box.",
    );
  const vegan = requirements.includes("vegan");
  const noDairy =
    vegan ||
    requirements.some((value) => /dairy/.test(value)) ||
    allergies.some((value) => /milk|dairy|yogurt|yoghurt/i.test(value));
  const noGluten =
    requirements.some((value) => /gluten/.test(value)) ||
    allergies.some((value) => /gluten|wheat/i.test(value));
  const has = (name: string) =>
    names.some((value) =>
      (" " + ingredientName(value) + " ").includes(" " + name + " "),
    );
  const candidates: CookingGuide[] = [];
  const potato = potatoGuide(servings, names, "", []);
  if (potato) candidates.push({ ...potato, id: "boiled-potatoes" });
  if (has("potato") && has("yogurt") && !noDairy)
    candidates.push({
      id: "potato-yogurt",
      title: "Boiled potatoes with a cool yogurt side",
      ingredients: [
        `${250 * servings} g potatoes`,
        `${100 * servings} g plain yogurt`,
        `${1000 * servings} ml water`,
      ],
      steps: [
        "Wash the potatoes and cut into roughly 3 cm pieces. Keep the yogurt refrigerated while the potatoes cook.",
        "Put the potato pieces in a saucepan and add the measured water, adding more if needed to cover them. Bring to a boil, then simmer for 15–20 minutes until a fork slides easily into the largest piece.",
        "Carefully drain the potatoes through a colander and let the steam escape. If the centre is still firm, return to water and continue simmering until tender.",
        "Portion the plain yogurt into a separate small bowl. Serve the warm potatoes with the cool yogurt on the side; do not boil the yogurt or mix in unidentified dosa batter.",
      ],
      missing: [],
    });
  if (has("pasta") && has("tomato") && !noGluten)
    candidates.push({
      id: "tomato-pasta",
      title: "Simple tomato pasta",
      ingredients: [
        `${80 * servings} g dry pasta`,
        `${200 * servings} g tomatoes`,
        `${5 * servings} ml cooking oil`,
        `${1000 * servings} ml water`,
      ],
      steps: [
        "Wash the tomatoes, remove the stalks and chop them into small pieces. Measure the dry pasta and cooking oil before starting.",
        "Bring the measured water to a boil in a large saucepan. Add the pasta and cook for the time on its packet, stirring occasionally, until tender. Keep a little cooking water before draining.",
        "Heat the oil in a second pan over medium heat. Add the tomatoes and simmer for 10–15 minutes, stirring, until they soften into a sauce. Add a splash of reserved cooking water if it becomes dry.",
        "Stir the drained pasta into the hot tomato sauce until evenly coated and heated through, then divide between plates and serve.",
      ],
      missing: [],
    });
  if (has("egg") && !vegan)
    candidates.push({
      id: "scrambled-eggs",
      title: "Simple scrambled eggs",
      ingredients: [`${2 * servings} eggs`, `${5 * servings} ml cooking oil`],
      steps: [
        "Crack the eggs into a clean bowl, discard the shells and beat with a fork until the yolks and whites are combined.",
        "Heat the cooking oil in a non-stick pan over medium-low heat. Pour in the beaten eggs and allow the edges to begin setting.",
        "Gently stir and fold with a spatula for about 3–5 minutes, adjusting the heat as needed, until the eggs are fully set with no runny liquid remaining.",
        "Turn off the heat, transfer to plates and serve immediately. Wash utensils and surfaces that touched the raw eggs.",
      ],
      missing: [],
    });
  if (has("carrot"))
    candidates.push({
      id: "carrot-soup",
      title: "Simple carrot soup",
      ingredients: [
        `${250 * servings} g carrots`,
        `${350 * servings} ml water`,
        `${5 * servings} ml cooking oil`,
      ],
      steps: [
        "Wash and peel the carrots, trim their ends and slice into thin rounds so they cook at a similar rate.",
        "Heat the oil in a saucepan over medium heat. Add the carrots and stir for about 3 minutes without allowing them to burn.",
        "Add the measured water and bring to a boil. Lower the heat and simmer for 20–25 minutes until the carrot pieces are very soft, adding water if needed to prevent the pan drying out.",
        "Turn off the heat and mash for a chunky soup. For a smoother soup, allow it to cool before blending according to the blender instructions, then reheat until steaming before serving.",
      ],
      missing: [],
    });
  if (has("mushroom"))
    candidates.push({
      id: "quick-mushrooms",
      title: "Quick pan-cooked mushrooms",
      ingredients: [
        `${150 * servings} g cultivated mushrooms`,
        `${5 * servings} ml cooking oil`,
        `${1 * servings} garlic cloves`,
      ],
      steps: [
        "Use cultivated mushrooms from a reliable shop. Wipe off visible dirt, trim the stem ends and slice the mushrooms into even pieces. Finely chop the garlic.",
        "Heat the measured oil in a frying pan over medium heat. Add the mushrooms in a single layer and cook for 6–8 minutes, stirring occasionally, until their moisture evaporates and they are browned and steaming throughout.",
        "Add the chopped garlic and stir for about 1 minute without letting it burn. Remove from the heat and serve the mushrooms hot. Check that you have enough mushrooms for the chosen servings.",
      ],
      missing: [],
    });
  if (has("lentil"))
    candidates.push({
      id: "simple-lentils",
      title: "Simple simmered lentils",
      ingredients: [
        `${75 * servings} g dry lentils`,
        `${400 * servings} ml water`,
        `${5 * servings} ml cooking oil`,
      ],
      steps: [
        "Check the lentil packet for soaking and cooking directions. Remove any debris, then rinse the measured dry lentils in a sieve under clean water.",
        "Put the lentils and measured water in a saucepan. Bring to a boil, then lower the heat and simmer, stirring occasionally. Follow the packet's time, often 15–30 minutes depending on the lentil type, and add water if the pan becomes dry.",
        "When the lentils are tender throughout, drain excess water if needed and stir in the measured oil. Serve hot. Follow the packet's storage guidance for leftovers.",
      ],
      missing: [],
    });
  if (has("banana") && has("yogurt") && !noDairy)
    candidates.push({
      id: "banana-yogurt",
      title: "Banana and yogurt bowl",
      ingredients: [
        `${1 * servings} bananas`,
        `${150 * servings} g plain yogurt`,
      ],
      steps: [
        "Wash your hands and use a clean bowl and knife. Take the measured plain yogurt from the refrigerator.",
        "Peel the banana and slice it into bite-sized rounds, discarding the peel. Divide the yogurt between serving bowls.",
        "Arrange the banana slices over the cool yogurt and serve immediately. No cooking is needed; return any unused yogurt to the refrigerator promptly.",
      ],
      missing: [],
    });
  if (has("rice"))
    candidates.push({
      id: "plain-rice",
      title: "Simple boiled rice",
      ingredients: [
        `${75 * servings} g dry rice`,
        `${1000 * servings} ml water`,
      ],
      steps: [
        "Check the rice packet for its cooking instructions. Measure the dry rice, rinse in a sieve if directed by the packet, and use a saucepan large enough for the selected servings.",
        "Bring the measured water to a boil, add the rice and reduce the heat to a steady simmer. Cook for the time specified on the packet, stirring occasionally and adding water if the pan becomes dry.",
        "Taste a grain to check that the centre is tender. Continue simmering if still firm, then carefully drain through a fine sieve and serve hot. Follow the packet's storage instructions for leftovers.",
      ],
      missing: [],
    });
  if (has("tomato"))
    candidates.push({
      id: "tomato-salad",
      title: "Simple tomato salad",
      ingredients: [
        `${200 * servings} g tomatoes`,
        `${5 * servings} ml olive oil`,
        `${5 * servings} ml lemon juice`,
      ],
      steps: [
        "Wash your hands, rinse the tomatoes under clean running water and dry them. Use a clean knife and board to remove the stalks and slice the tomatoes into bite-sized pieces.",
        "Put the tomato pieces into a clean bowl and add the measured olive oil and lemon juice. Toss gently until the pieces are evenly coated.",
        "Divide the salad between plates and serve immediately. No cooking is needed; refrigerate any unused prepared salad promptly according to the ingredient storage instructions.",
      ],
      missing: [],
    });
  if (has("cucumber") && has("yogurt") && !noDairy)
    candidates.push({
      id: "cucumber-yogurt",
      title: "Cucumber and yogurt dip",
      ingredients: [
        `${100 * servings} g cucumber`,
        `${150 * servings} g plain yogurt`,
      ],
      steps: [
        "Wash the cucumber under clean running water, dry it and trim the ends. Finely dice it on a clean board; remove very watery seeds if preferred.",
        "Place the measured cool plain yogurt in a bowl and fold in the diced cucumber until evenly mixed. Do not heat or boil the yogurt.",
        "Serve the dip cool as a side dish. No cooking is needed; keep unused yogurt and prepared dip refrigerated according to the product label.",
      ],
      missing: [],
    });
  if (has("apple") && has("banana"))
    candidates.push({
      id: "apple-banana",
      title: "Apple and banana fruit bowl",
      ingredients: [`${1 * servings} apples`, `${1 * servings} bananas`],
      steps: [
        "Wash your hands and rinse the apples under clean running water. Use a clean knife to remove the cores and cut the apples into bite-sized pieces.",
        "Peel the bananas, discard the peels and slice into rounds. Divide the chopped apples and bananas between clean bowls and mix gently.",
        "Serve the fruit bowl immediately. No cooking is needed; refrigerate any unused cut fruit promptly and follow the original storage instructions.",
      ],
      missing: [],
    });
  return candidates.filter(
    (guide) =>
      !allergies.some((term) => {
        const needle = ingredientName(term);
        return (
          needle &&
          guide.ingredients.some((item) =>
            (" " + ingredientName(item) + " ").includes(" " + needle + " "),
          )
        );
      }),
  );
}

const singular: Record<string, string> = {
  cloves: "clove", bananas: "banana", apples: "apple", eggs: "egg", onions: "onion",
  tomatoes: "tomato", potatoes: "potato", carrots: "carrot", cucumbers: "cucumber",
  peppers: "pepper", lemons: "lemon", limes: "lime", slices: "slice", pieces: "piece",
  cups: "cup", tablespoons: "tablespoon", teaspoons: "teaspoon", pinches: "pinch",
  cans: "can", leaves: "leaf", sprigs: "sprig", stalks: "stalk", fillets: "fillet",
  breasts: "breast", thighs: "thigh", tortillas: "tortilla", avocados: "avocado",
};
// "1 garlic cloves" → "1 garlic clove"; only touches recipe ingredient lines with an amount of exactly 1.
export function tidyQuantities(text: string) {
  return text
    .split("\n")
    .map((line) => {
      const match = line.match(/^(\s*(?:[•*-]\s*)?1\s+)(.*)$/);
      if (!match) return line;
      const words = match[2].split(" ");
      for (let i = 0; i < Math.min(3, words.length); i++) {
        const plain = words[i].toLowerCase().replace(/[^a-z]/g, "");
        if (singular[plain]) {
          words[i] = words[i].replace(new RegExp(plain, "i"), singular[plain]);
          break;
        }
      }
      return match[1] + words.join(" ");
    })
    .join("\n");
}
