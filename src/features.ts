import { AdvancedState, validateAdvanced } from "./advanced";
import type { Food, UsedFood } from "./core";
import { daysLeft } from "./core";
export type ReminderSettings = {
  enabled: boolean;
  daysBefore: number;
  hour: number;
  minute: number;
};
export type ShoppingItem = { id: string; name: string; checked: boolean };
export type SavedRecipe = {
  id: string;
  title: string;
  text: string;
  savedAt: number;
};
export type WasteRecord = {
  id: string;
  foodId: string;
  name: string;
  quantity: string;
  reason: string;
  discardedAt: number;
  estimatedPrice: number;
  weightKg: number;
};
export type Features = {
  shopping: ShoppingItem[];
  favorites: SavedRecipe[];
  waste: WasteRecord[];
  reminders: ReminderSettings;
  advanced?: AdvancedState;
};
export type BackupInventory = {
  foods: Food[];
  used: UsedFood[];
  features?: Features;
};
export const defaultReminders: ReminderSettings = {
  enabled: true,
  daysBefore: 1,
  hour: 9,
  minute: 0,
};
export function emptyFeatures(): Features {
  return {
    shopping: [],
    favorites: [],
    waste: [],
    reminders: { ...defaultReminders },
  };
}
export function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T12:00:00Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
export function validateFood(food: Food) {
  if (!food) throw Error("Missing food record.");
  if (
    [food.ingredients, food.barcode, food.openedOn, food.openedReminderOn].some(
      (value) => value !== undefined && typeof value !== "string",
    )
  )
    throw Error("Invalid food details.");
  if (food.location && !["Fridge", "Freezer", "Pantry"].includes(food.location))
    throw Error("Choose Fridge, Freezer or Pantry.");
  if (food.openedOn && !isValidDate(food.openedOn))
    throw Error("Check the opened date.");
  if (
    food.openedReminderOn &&
    (!food.openedOn ||
      !isValidDate(food.openedReminderOn) ||
      food.openedReminderOn < food.openedOn)
  )
    throw Error(
      "The opened-food reminder must be on or after the opened date.",
    );
  if (
    !food ||
    typeof food.id !== "string" ||
    !food.id ||
    typeof food.name !== "string" ||
    !food.name.trim() ||
    typeof food.quantity !== "string" ||
    !food.quantity.trim() ||
    !isValidDate(food.expires) ||
    !Number.isFinite(food.added) ||
    [food.estimatedPrice, food.weightKg].some(
      (n) => n !== undefined && (!Number.isFinite(n) || n < 0),
    )
  )
    throw Error("Check the food name, quantity, date, price and weight.");
}
export function validateReminders(value: ReminderSettings) {
  if (
    !value ||
    typeof value.enabled !== "boolean" ||
    ![value.daysBefore, value.hour, value.minute].every(Number.isInteger) ||
    value.daysBefore < 0 ||
    value.daysBefore > 30 ||
    value.hour < 0 ||
    value.hour > 23 ||
    value.minute < 0 ||
    value.minute > 59
  )
    throw Error("Use 0–30 days, an hour from 0–23 and minutes from 0–59.");
}
export function filterFoods(foods: Food[], query: string, filter: string) {
  return foods
    .filter((food) => {
      const days = daysLeft(food.expires);
      return (
        food.name.toLowerCase().includes(query.trim().toLowerCase()) &&
        (filter === "All" ||
          (filter === "Use soon" && days >= 0 && days <= 2) ||
          (filter === "Expired" && days < 0) ||
          (filter === "Fresh" && days > 2))
      );
    })
    .sort((a, b) => a.expires.localeCompare(b.expires));
}
export function consumePortion(food: Food, amount?: number) {
  const match = food.quantity.match(/^\s*(\d+(?:\.\d+)?)\s*(.*?)\s*$/);
  if (amount === undefined)
    return { remaining: null, quantity: food.quantity, fraction: 1 };
  if (!match)
    throw Error(
      "Partial use needs a numeric quantity, for example 6 eggs or 500 g.",
    );
  const total = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0 || amount > total)
    throw Error(
      "Enter an amount above zero and no greater than the remaining quantity.",
    );
  const rest = Math.round((total - amount) * 1e6) / 1e6;
  return {
    remaining:
      rest === 0
        ? null
        : {
            ...food,
            quantity: String(rest) + (match[2] ? " " + match[2] : ""),
            estimatedPrice: (food.estimatedPrice || 0) * (rest / total),
            weightKg: (food.weightKg || 0) * (rest / total),
          },
    quantity: String(amount) + (match[2] ? " " + match[2] : ""),
    fraction: amount / total,
  };
}
export function addShoppingItems(items: ShoppingItem[], names: string[]) {
  const next = [...items];
  for (const raw of names) {
    const name = raw.replace(/^[•*\-\s]+/, "").trim();
    if (
      name &&
      !/^none[.!]?$/i.test(name) &&
      !next.some((item) => item.name.toLowerCase() === name.toLowerCase())
    )
      next.push({
        id: Date.now() + "-" + Math.random().toString(36).slice(2),
        name,
        checked: false,
      });
  }
  return next;
}
export function missingIngredients(recipe: string) {
  return (recipe.split(/Missing ingredients\s*\n/i)[1] || "")
    .split(/[,\n]/)
    .map((value) => value.trim())
    .filter(Boolean);
}
export function exportBackup(inventory: BackupInventory) {
  return JSON.stringify(
    {
      format: "FridgeChef",
      version: 1,
      exportedAt: new Date().toISOString(),
      inventory,
    },
    null,
    2,
  );
}
export function parseBackup(text: string): BackupInventory {
  if (text.length > 5000000) throw Error("Backup is too large.");
  const wrapper = JSON.parse(text);
  if (wrapper.format !== "FridgeChef" || wrapper.version !== 1)
    throw Error("Use a FridgeChef version 1 backup.");
  const value = wrapper.inventory;
  if (
    !value ||
    !Array.isArray(value.foods) ||
    !Array.isArray(value.used) ||
    value.foods.length > 500
  )
    throw Error("Invalid inventory backup.");
  const ids = new Set<string>();
  value.foods.forEach((food: Food) => {
    validateFood(food);
    if (ids.has(food.id)) throw Error("Duplicate food IDs.");
    ids.add(food.id);
    delete food.reminderId;
    delete food.openedReminderId;
  });
  value.used.forEach((item: UsedFood) => {
    if (
      !item ||
      typeof item.id !== "string" ||
      typeof item.name !== "string" ||
      (item.quantity !== undefined && typeof item.quantity !== "string") ||
      !Number.isFinite(item.usedAt) ||
      ![item.estimatedPrice, item.weightKg].every(
        (n) => Number.isFinite(n) && n >= 0,
      )
    )
      throw Error("Invalid usage history.");
  });
  const f = value.features || emptyFeatures();
  validateReminders(f.reminders);
  if (
    !Array.isArray(f.shopping) ||
    !Array.isArray(f.favorites) ||
    !Array.isArray(f.waste)
  )
    throw Error("Invalid feature data.");
  f.shopping.forEach((i: ShoppingItem) => {
    if (
      !i ||
      typeof i.id !== "string" ||
      typeof i.name !== "string" ||
      typeof i.checked !== "boolean"
    )
      throw Error("Invalid shopping list.");
  });
  f.favorites.forEach((i: SavedRecipe) => {
    if (
      !i ||
      typeof i.id !== "string" ||
      typeof i.title !== "string" ||
      typeof i.text !== "string" ||
      !Number.isFinite(i.savedAt)
    )
      throw Error("Invalid saved recipe.");
  });
  f.waste.forEach((i: WasteRecord) => {
    if (
      !i ||
      typeof i.id !== "string" ||
      typeof i.foodId !== "string" ||
      typeof i.name !== "string" ||
      typeof i.quantity !== "string" ||
      typeof i.reason !== "string" ||
      !Number.isFinite(i.discardedAt) ||
      ![i.estimatedPrice, i.weightKg].every((n) => Number.isFinite(n) && n >= 0)
    )
      throw Error("Invalid waste history.");
  });
  if (f.advanced) validateAdvanced(f.advanced, isValidDate);
  return { ...value, features: f };
}
export function exportCsv(foods: Food[]) {
  const quote = (value: unknown) =>
    '"' + String(value ?? "").replace(/"/g, '""') + '"';
  return [
    ["Name", "Quantity", "Expiry", "Estimated price", "Weight kg"],
    ...foods.map((f) => [
      f.name,
      f.quantity,
      f.expires,
      f.estimatedPrice,
      f.weightKg,
    ]),
  ]
    .map((row) => row.map(quote).join(","))
    .join("\r\n");
}
