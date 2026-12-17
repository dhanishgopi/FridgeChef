export type Food = {
  id: string;
  name: string;
  ingredients?: string;
  barcode?: string;
  quantity: string;
  expires: string;
  added: number;
  estimatedPrice?: number;
  weightKg?: number;
  reminderId?: string;
  openedReminderId?: string;
  location?: "Fridge" | "Freezer" | "Pantry";
  openedOn?: string;
  openedReminderOn?: string;
};
export type UsedFood = {
  id: string;
  name: string;
  usedAt: number;
  quantity?: string;
  estimatedPrice: number;
  weightKg: number;
};
export type Recipe = { name: string; ingredients: string[]; steps: string };
export const DAYS = 86400000;
export function daysLeft(date: string, now = new Date()) {
  const [year, month, day] = date.split("-").map(Number);
  return Math.round(
    (Date.UTC(year, month - 1, day) -
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
      DAYS,
  );
}
export function status(food: Food) {
  const d = daysLeft(food.expires);
  return d < 0
    ? "Expired"
    : d === 0
      ? "Expires today"
      : d <= 2
        ? "Use soon"
        : "Fresh";
}
export function score(recipe: Recipe, foods: Food[]) {
  foods = foods.filter((f) => daysLeft(f.expires) >= 0);
  let points = 0;
  for (const ingredient of recipe.ingredients) {
    const item = foods.find(
      (f) =>
        f.name.toLowerCase().includes(ingredient.toLowerCase()) ||
        ingredient.toLowerCase().includes(f.name.toLowerCase()),
    );
    if (item) points += daysLeft(item.expires) <= 2 ? 3 : 2;
    else points -= 1;
  }
  return points;
}
export const recipes: Recipe[] = [
  {
    name: "Vegetable omelette",
    ingredients: ["egg", "tomato", "onion"],
    steps:
      "Chop the vegetables. Beat the eggs. Cook everything in a pan until set.",
  },
  {
    name: "Tomato pasta",
    ingredients: ["pasta", "tomato", "onion"],
    steps: "Boil pasta. Cook chopped tomato and onion. Mix and serve.",
  },
  {
    name: "Quick fried rice",
    ingredients: ["rice", "egg", "carrot"],
    steps: "Cook rice. Fry the carrot and egg. Add rice and heat thoroughly.",
  },
  {
    name: "Fruit yoghurt bowl",
    ingredients: ["yoghurt", "banana", "apple"],
    steps: "Slice the fruit and serve with yoghurt.",
  },
];
