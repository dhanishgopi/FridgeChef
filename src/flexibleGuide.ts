import { ingredientName, recipeMissing } from "./recipeOutput";

// Simple, measured sides for common vegetables when the online catalogue has no match.
// Unknown foods and animal products are deliberately excluded: their safe preparation varies.
const vegetables: Record<string, { grams: number; minutes: string; prep: string }> = {
  cauliflower: { grams: 200, minutes: "25–30", prep: "Cut into small, even florets" },
  broccoli: { grams: 200, minutes: "18–22", prep: "Cut into small, even florets" },
  zucchini: { grams: 200, minutes: "18–22", prep: "Cut into thick half-moon pieces" },
  courgette: { grams: 200, minutes: "18–22", prep: "Cut into thick half-moon pieces" },
  carrot: { grams: 200, minutes: "25–30", prep: "Cut into even, bite-sized pieces" },
  "bell pepper": { grams: 200, minutes: "18–22", prep: "Remove the seeds and cut into strips" },
  pepper: { grams: 200, minutes: "18–22", prep: "Remove the seeds and cut into strips" },
  pumpkin: { grams: 200, minutes: "30–35", prep: "Remove the seeds and cut into small cubes" },
  aubergine: { grams: 200, minutes: "25–30", prep: "Cut into bite-sized cubes" },
  eggplant: { grams: 200, minutes: "25–30", prep: "Cut into bite-sized cubes" },
  asparagus: { grams: 180, minutes: "10–15", prep: "Trim the tough ends" },
  "green beans": { grams: 180, minutes: "15–20", prep: "Trim the stem ends" },
};

export function vegetableGuide(
  requested: string, servings: number, availableNames: string[], diet: string, allergies: string[],
) {
  const food = ingredientName(requested);
  const vegetable = vegetables[food];
  if (!vegetable || !Number.isInteger(servings) || servings < 1 || servings > 12) return;
  if (diet.trim() && !/^(?:vegetarian|vegan|dairy[- ]free|gluten[- ]free)$/i.test(diet.trim())) return;
  if (allergies.some((term) => ingredientName(term) === food || /\b(?:olive|oil)\b/i.test(term))) return;
  const ingredients = [`${vegetable.grams * servings} g ${food}`, `${5 * servings} ml olive oil`];
  const missing = recipeMissing(ingredients, availableNames);
  return `Simple roasted ${food}\nServings: ${servings}` +
    "\n\nOffline vegetable guide · a basic side dish, not a personalised AI recipe. Check the food label, allergies and oven instructions before cooking." +
    "\n\nIngredients\n" + ingredients.map((item) => "• " + item).join("\n") +
    `\n\nCooking steps\n1. Heat the oven to 200°C. Wash the ${food} and ${vegetable.prep.toLowerCase()}.` +
    `\n2. Toss the ${food} with the measured oil, then spread in one layer on a baking tray. Leave space between pieces so they roast evenly.` +
    `\n3. Roast for ${vegetable.minutes} minutes, turning once halfway through. Continue until the pieces are tender and lightly browned; check the thickest piece.` +
    `\n4. Let the tray cool briefly and serve the ${food} warm as a side dish.` +
    "\n\nMissing ingredients\n" + (missing.join(", ") || "None");
}
