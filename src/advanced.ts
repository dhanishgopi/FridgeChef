import { tidyQuantities } from "./recipeOutput";
import type { Food, UsedFood } from "./core";
import type { WasteRecord } from "./features";
export type Location = "Fridge" | "Freezer" | "Pantry";
export type BarcodeProduct = {
  barcode: string;
  name: string;
  ingredients: string;
  confirmedAt: number;
};
export type PlannedMeal = {
  id: string;
  date: string;
  title: string;
  recipe: string;
  servings: number;
};
export type AdvancedState = {
  allergies: string[];
  barcodes: BarcodeProduct[];
  meals: PlannedMeal[];
  catalogMigrated?: boolean;
};
export function advancedState(value?: AdvancedState): AdvancedState {
  return {
    allergies: value?.allergies || [],
    barcodes: value?.barcodes || [],
    meals: value?.meals || [],
    catalogMigrated: value?.catalogMigrated || false,
  };
}
export function rememberProduct(
  value: AdvancedState,
  food: Food,
): AdvancedState {
  if (!food.barcode?.trim() || !food.name.trim()) return value;
  const product = {
    barcode: food.barcode.trim(),
    name: food.name.trim(),
    ingredients: food.ingredients || "",
    confirmedAt: Date.now(),
  };
  return {
    ...value,
    barcodes: [
      product,
      ...value.barcodes.filter((item) => item.barcode !== product.barcode),
    ],
  };
}
export function allergyMatches(text: string, terms: string[]) {
  const words = " " + text.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  return terms.filter((term) => {
    const needle = term
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, " ");
    return (
      needle.length > 0 &&
      (words.includes(" " + needle + " ") ||
        words.includes(" " + needle + "s "))
    );
  });
}
export function validateServings(servings: number) {
  if (!Number.isInteger(servings) || servings < 1 || servings > 12)
    throw Error("Choose a serving count from 1 to 12.");
}
export function recipeServings(text: string) {
  return Number(text.match(/^Servings:\s*(\d+)/im)?.[1] || 1);
}
export function scaleRecipe(text: string, from: number, to: number) {
  validateServings(from);
  validateServings(to);
  const lines = text.split("\n"),
    start = lines.findIndex((line) => /^Ingredients\s*$/i.test(line));
  const end = lines.findIndex(
    (line, index) => index > start && /^Cooking steps\s*$/i.test(line),
  );
  if (start < 0 || end < 0)
    throw Error("This recipe has no recognised ingredient section.");
  const unscaled: string[] = [];
  function number(value: string) {
    const parts = value.split("/").map(Number);
    return parts.length === 2 ? parts[0] / parts[1] : parts[0];
  }
  const scaled = lines.map((line, index) => {
    if (index <= start || index >= end || !line.trim()) return line;
    const leading = line.match(/^([•*\-\s]*)(\d+(?:\.\d+)?(?:\/\d+)?)(\s+.+)$/);
    const trailing = line.match(/^(.*:\s*)(\d+(?:\.\d+)?(?:\/\d+)?)(\s*.*)$/);
    const match = leading || trailing;
    if (!match || !Number.isFinite(number(match[2])) || number(match[2]) <= 0) {
      unscaled.push(line);
      return line;
    }
    const amount = Math.round(((number(match[2]) * to) / from) * 1000) / 1000;
    if (amount <= 0) {
      unscaled.push(line);
      return line;
    }
    return match[1] + amount + match[3];
  });
  const result = scaled.join("\n").replace(/^Servings:\s*\d+\s*\n?/im, "");
  const split = result.indexOf("\n");
  const formatted =
    split < 0
      ? result + "\nServings: " + to
      : result.slice(0, split) + "\nServings: " + to + result.slice(split);
  return { text: tidyQuantities(formatted), unscaled };
}
export function weekDates(start: string) {
  const date = new Date(start + "T12:00:00Z");
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== start
  )
    throw Error("Enter a valid week start as YYYY-MM-DD.");
  return Array.from({ length: 7 }, (_, offset) => {
    const day = new Date(date);
    day.setUTCDate(day.getUTCDate() + offset);
    return day.toISOString().slice(0, 10);
  });
}
export function consumptionSummary(used: UsedFood[], waste: WasteRecord[]) {
  const grouped = new Map<
    string,
    {
      name: string;
      uses: number;
      discards: number;
      usedKg: number;
      discardedKg: number;
    }
  >();
  for (const item of used) {
    const key = item.name.trim().toLowerCase(),
      row = grouped.get(key) || {
        name: item.name,
        uses: 0,
        discards: 0,
        usedKg: 0,
        discardedKg: 0,
      };
    row.uses++;
    row.usedKg += item.weightKg;
    grouped.set(key, row);
  }
  for (const item of waste) {
    const key = item.name.trim().toLowerCase(),
      row = grouped.get(key) || {
        name: item.name,
        uses: 0,
        discards: 0,
        usedKg: 0,
        discardedKg: 0,
      };
    row.discards++;
    row.discardedKg += item.weightKg;
    grouped.set(key, row);
  }
  return Array.from(grouped.values()).sort(
    (a, b) => b.uses - a.uses || a.name.localeCompare(b.name),
  );
}
export function validateAdvanced(
  value: AdvancedState,
  validDate: (value: string) => boolean,
) {
  if (
    value.catalogMigrated !== undefined &&
    typeof value.catalogMigrated !== "boolean"
  )
    throw Error("Invalid barcode migration state.");
  if (
    !value ||
    !Array.isArray(value.allergies) ||
    !value.allergies.every((term) => typeof term === "string") ||
    !Array.isArray(value.barcodes) ||
    !Array.isArray(value.meals)
  )
    throw Error("Invalid profile, barcode or planner data.");
  for (const item of value.barcodes)
    if (
      !item ||
      typeof item.barcode !== "string" ||
      !item.barcode ||
      typeof item.name !== "string" ||
      typeof item.ingredients !== "string" ||
      !Number.isFinite(item.confirmedAt)
    )
      throw Error("Invalid barcode memory.");
  for (const item of value.meals) {
    if (
      !item ||
      typeof item.id !== "string" ||
      typeof item.date !== "string" ||
      !validDate(item.date) ||
      typeof item.title !== "string" ||
      typeof item.recipe !== "string"
    )
      throw Error("Invalid planned meal.");
    validateServings(item.servings);
  }
}
import type { BackupInventory, Features } from "./features";
export function undoInventory(
  current: BackupInventory & { features: Features },
  snapshot: BackupInventory,
) {
  return {
    ...current,
    foods: snapshot.foods,
    used: snapshot.used,
    features: { ...current.features, waste: snapshot.features?.waste || [] },
  };
}
