import type { Features } from "./features";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Food, UsedFood } from "./core";

export type Inventory = {
  foods: Food[];
  used: UsedFood[];
  features?: Features;
};
const KEY = "fridgechef.inventory.v2";

// Migrate existing installations without discarding the original records.
export async function loadInventory(): Promise<Inventory> {
  const current = await AsyncStorage.getItem(KEY);
  if (current) {
    const value = JSON.parse(current);
    if (!Array.isArray(value.foods) || !Array.isArray(value.used)) {
      throw new Error(
        "Saved inventory is invalid. Your stored data has been retained.",
      );
    }
    return value;
  }
  const [foods, used] = await AsyncStorage.multiGet([
    "fridgechef.food.v1",
    "fridgechef.used.v1",
  ]);
  const inventory = {
    foods: JSON.parse(foods[1] || "[]"),
    used: JSON.parse(used[1] || "[]"),
  };
  if (!Array.isArray(inventory.foods) || !Array.isArray(inventory.used)) {
    throw new Error(
      "Saved inventory could not be loaded. Your stored data has been retained.",
    );
  }
  return inventory;
}

// One document keeps inventory removal and usage history in the same commit.
export async function saveInventory(inventory: Inventory) {
  await AsyncStorage.setItem(KEY, JSON.stringify(inventory));
}
