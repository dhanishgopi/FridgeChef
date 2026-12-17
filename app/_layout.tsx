import {
  advancedState,
  rememberProduct,
  PlannedMeal,
  validateServings,
  undoInventory,
} from "../src/advanced";
import { Stack } from "expo-router";
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Alert, Button, Text, View } from "react-native";
import type { Food } from "../src/core";
import { loadInventory, saveInventory, Inventory } from "../src/storage";
import {
  scheduleExpiry,
  scheduleOpenedReminder,
  cancelExpiry,
  notifyFoodActivity,
  expiryPlan,
} from "../src/reminders";
import { dailySummaryEnabled, refreshDailySummaries } from "../src/dailySummary";
import {
  Features,
  ReminderSettings,
  emptyFeatures,
  validateFood,
  validateReminders,
  consumePortion,
  addShoppingItems,
  parseBackup,
  isValidDate,
} from "../src/features";

type Store = Omit<Inventory, "features"> & {
  features: Features;
  canUndo: boolean;
  undoLast: () => Promise<void>;
  setAllergies: (terms: string[]) => Promise<void>;
  planMeal: (meal: Omit<PlannedMeal, "id">) => Promise<void>;
  removeMeal: (id: string) => Promise<void>;
  forgetBarcode: (code: string) => Promise<void>;
  add: (food: Food) => Promise<void>;
  updateFood: (food: Food) => Promise<void>;
  remove: (id: string) => Promise<void>;
  markUsed: (id: string, amount?: number) => Promise<void>;
  discard: (id: string, reason: string) => Promise<void>;
  importFoods: (items: Food[]) => Promise<void>;
  addShopping: (names: string[]) => Promise<void>;
  toggleShopping: (id: string) => Promise<void>;
  removeShopping: (id: string) => Promise<void>;
  saveRecipe: (text: string) => Promise<void>;
  removeRecipe: (id: string) => Promise<void>;
  setReminders: (settings: ReminderSettings) => Promise<void>;
  restore: (text: string) => Promise<void>;
};
const Context = createContext<Store | null>(null);
export function useFridge() {
  const value = useContext(Context);
  if (!value) throw Error("Inventory is loading.");
  return value;
}
const extras = (value: Inventory) => value.features || emptyFeatures();
const id = () => Date.now() + "-" + Math.random().toString(36).slice(2);

export default function Layout() {
  const [inventory, setInventory] = useState<Inventory | null>(null),
    [error, setError] = useState("");
  const undoSnapshot = useRef<Inventory | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const current = useRef<Inventory>({ foods: [], used: [] }),
    queue = useRef(Promise.resolve());
  async function load() {
    setError("");
    try {
      await dailySummaryEnabled();
      const saved = await loadInventory();
      const previousFeatures = extras(saved);
      let catalog = advancedState(previousFeatures.advanced);
      if (!catalog.catalogMigrated) {
        for (const food of saved.foods)
          if (
            food.barcode &&
            !catalog.barcodes.some((item) => item.barcode === food.barcode)
          )
            catalog = rememberProduct(catalog, food);
        catalog = { ...catalog, catalogMigrated: true };
      }
      saved.features = { ...previousFeatures, advanced: catalog };
      current.current = saved;
      setInventory(saved);
      const startSettings = extras(saved).reminders;
      if (startSettings.enabled)
        void refreshDailySummaries(saved.foods, startSettings.hour, startSettings.minute).catch(() => {});
    } catch {
      setError("Saved food could not be loaded. Retry to protect your data.");
    }
  }
  useEffect(() => {
    void load();
  }, []);
  function commit(
    change: (value: Inventory) => Inventory,
    refreshReminders = false,
    captureUndo = true,
    activity = false,
    forceReminders = false,
  ) {
    const operation = queue.current.then(async () => {
      const before = current.current,
        next = change(before),
        created: string[] = [];
      try {
        if (refreshReminders) {
          const settings = extras(next).reminders;
          const settingsChanged =
            JSON.stringify(settings) !==
            JSON.stringify(extras(before).reminders);
          const foods: Food[] = [];
          for (const food of next.foods) {
            const old = before.foods.find((item) => item.id === food.id);
            if (
              old &&
              !settingsChanged &&
              !forceReminders &&
              (old.reminderId || !expiryPlan(food, settings)) &&
              old.name === food.name &&
              old.expires === food.expires &&
              old.openedOn === food.openedOn &&
              old.openedReminderOn === food.openedReminderOn
            ) {
              foods.push({
                ...food,
                reminderId: old.reminderId,
                openedReminderId: old.openedReminderId,
              });
              continue;
            }
            const reminderId = await scheduleExpiry(food, settings);
            if (reminderId) created.push(reminderId);
            const openedReminderId = await scheduleOpenedReminder(
              food,
              settings,
            );
            if (openedReminderId) created.push(openedReminderId);
            foods.push({ ...food, reminderId, openedReminderId });
          }
          next.foods = foods;
        }
        await saveInventory(next);
        if (!captureUndo) {
          undoSnapshot.current = null;
          setCanUndo(false);
        }
        if (
          captureUndo &&
          (JSON.stringify(before.foods) !== JSON.stringify(next.foods) ||
            JSON.stringify(before.used) !== JSON.stringify(next.used) ||
            JSON.stringify(extras(before).waste) !==
              JSON.stringify(extras(next).waste))
        ) {
          undoSnapshot.current = before;
          setCanUndo(true);
        }
        current.current = next;
        setInventory(next);
      } catch (e) {
        await Promise.all(
          created.map((value) => cancelExpiry(value).catch(() => {})),
        );
        throw e;
      }
      if (refreshReminders) {
        const summarySettings = extras(next).reminders;
        void refreshDailySummaries(
          summarySettings.enabled ? next.foods : [],
          summarySettings.hour,
          summarySettings.minute,
        ).catch(() => {});
        const retained = new Set(
          next.foods.flatMap((food) => [
            food.reminderId,
            food.openedReminderId,
          ]),
        );
        await Promise.all(
          before.foods
            .flatMap((food) => [food.reminderId, food.openedReminderId])
            .filter((value) => value && !retained.has(value))
            .map((value) => cancelExpiry(value).catch(() => {})),
        );
      }
      // Only notify after the inventory commit succeeds. Notification delivery
      // failure must not make a completed save look like a failed food action.
      if (activity)
        await notifyFoodActivity(before.foods, next.foods).catch(() => {
          Alert.alert(
            "Food saved",
            "The inventory change was saved, but its notification could not be sent. Check notification permission in Android settings.",
          );
        });
    });
    queue.current = operation.catch(() => {});
    return operation;
  }
  function add(food: Food) {
    validateFood(food);
    return commit(
      (value) => {
        if (value.foods.some((item) => item.id === food.id))
          throw Error("This food is already saved.");
        return {
          ...value,
          foods: [
            ...value.foods,
            { ...food, reminderId: undefined, openedReminderId: undefined },
          ],
          features: {
            ...extras(value),
            advanced: rememberProduct(
              advancedState(extras(value).advanced),
              food,
            ),
          },
        };
      },
      true,
      true,
      true,
    );
  }
  function updateFood(food: Food) {
    validateFood(food);
    return commit(
      (v) => {
        if (!v.foods.some((item) => item.id === food.id))
          throw Error("This food was already removed.");
        return {
          ...v,
          features: {
            ...extras(v),
            advanced: rememberProduct(advancedState(extras(v).advanced), food),
          },
          foods: v.foods.map((item) =>
            item.id === food.id ? { ...food } : item,
          ),
        };
      },
      true,
      true,
      true,
    );
  }
  function markUsed(foodId: string, amount?: number) {
    return commit(
      (v) => {
        const food = v.foods.find((item) => item.id === foodId);
        if (!food) return v;
        const portion = consumePortion(food, amount);
        return {
          ...v,
          foods: portion.remaining
            ? v.foods.map((item) =>
                item.id === foodId ? portion.remaining! : item,
              )
            : v.foods.filter((item) => item.id !== foodId),
          used: [
            ...v.used,
            {
              id: id(),
              name: food.name,
              usedAt: Date.now(),
              quantity: portion.quantity,
              estimatedPrice: (food.estimatedPrice || 0) * portion.fraction,
              weightKg: (food.weightKg || 0) * portion.fraction,
            },
          ],
        };
      },
      true,
      true,
      true,
    );
  }
  function changeFeatures(change: (value: Features) => Features) {
    return commit((v) => ({ ...v, features: change(extras(v)) }));
  }
  if (!inventory)
    return (
      <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>
        {error ? (
          <>
            <Text>{error}</Text>
            <Button title="Retry" onPress={load} />
          </>
        ) : (
          <ActivityIndicator />
        )}
      </View>
    );
  return (
    <Context.Provider
      value={{
        ...inventory,
        features: extras(inventory),
        canUndo,
        undoLast: () =>
          commit(
            (v) => {
              const snapshot = undoSnapshot.current;
              if (!snapshot) throw Error("No inventory action to undo.");
              return undoInventory({ ...v, features: extras(v) }, snapshot);
            },
            true,
            false,
          ),
        setAllergies: (terms) =>
          changeFeatures((f) => ({
            ...f,
            advanced: {
              ...advancedState(f.advanced),
              allergies: [
                ...new Set(terms.map((term) => term.trim()).filter(Boolean)),
              ],
            },
          })),
        planMeal: (meal) => {
          validateServings(meal.servings);
          if (!isValidDate(meal.date)) throw Error("Enter a valid meal date.");
          return changeFeatures((f) => ({
            ...f,
            advanced: {
              ...advancedState(f.advanced),
              meals: [
                ...advancedState(f.advanced).meals,
                { ...meal, id: id() },
              ],
            },
          }));
        },
        removeMeal: (mealId) =>
          changeFeatures((f) => ({
            ...f,
            advanced: {
              ...advancedState(f.advanced),
              meals: advancedState(f.advanced).meals.filter(
                (meal) => meal.id !== mealId,
              ),
            },
          })),
        forgetBarcode: (code) =>
          changeFeatures((f) => ({
            ...f,
            advanced: {
              ...advancedState(f.advanced),
              barcodes: advancedState(f.advanced).barcodes.filter(
                (product) => product.barcode !== code,
              ),
            },
          })),
        add,
        updateFood,
        markUsed,
        remove: (foodId) =>
          commit(
            (v) => ({
              ...v,
              foods: v.foods.filter((item) => item.id !== foodId),
            }),
            true,
            true,
            true,
          ),
        discard: (foodId, reason) =>
          commit(
            (v) => {
              const food = v.foods.find((item) => item.id === foodId);
              if (!food) return v;
              if (!reason.trim())
                throw Error("Enter a reason for discarding the food.");
              return {
                ...v,
                foods: v.foods.filter((item) => item.id !== foodId),
                features: {
                  ...extras(v),
                  waste: [
                    ...extras(v).waste,
                    {
                      id: id(),
                      foodId,
                      name: food.name,
                      quantity: food.quantity,
                      reason: reason.trim(),
                      discardedAt: Date.now(),
                      estimatedPrice: food.estimatedPrice || 0,
                      weightKg: food.weightKg || 0,
                    },
                  ],
                },
              };
            },
            true,
            true,
            true,
          ),
        importFoods: (items) => {
          items.forEach(validateFood);
          return commit(
            (v) => ({
              ...v,
              foods: [
                ...v.foods,
                ...items.filter(
                  (food) => !v.foods.some((old) => old.id === food.id),
                ),
              ],
            }),
            true,
          );
        },
        addShopping: (names) =>
          changeFeatures((f) => ({
            ...f,
            shopping: addShoppingItems(f.shopping, names),
          })),
        toggleShopping: (itemId) =>
          changeFeatures((f) => ({
            ...f,
            shopping: f.shopping.map((item) =>
              item.id === itemId ? { ...item, checked: !item.checked } : item,
            ),
          })),
        removeShopping: (itemId) =>
          changeFeatures((f) => ({
            ...f,
            shopping: f.shopping.filter((item) => item.id !== itemId),
          })),
        saveRecipe: (text) => {
          if (!text.trim()) return Promise.resolve();
          return changeFeatures((f) => ({
            ...f,
            favorites: f.favorites.some((item) => item.text === text)
              ? f.favorites
              : [
                  {
                    id: id(),
                    title: text.split("\n")[0],
                    text,
                    savedAt: Date.now(),
                  },
                  ...f.favorites,
                ],
          }));
        },
        removeRecipe: (recipeId) =>
          changeFeatures((f) => ({
            ...f,
            favorites: f.favorites.filter((item) => item.id !== recipeId),
          })),
        setReminders: (settings) => {
          validateReminders(settings);
          return commit(
            (v) => ({ ...v, features: { ...extras(v), reminders: settings } }),
            true,
            true,
            false,
            true,
          );
        },
        restore: (text) => {
          const backup = parseBackup(text);
          return commit(() => backup, true, false);
        },
      }}
    >
      <Stack screenOptions={{ headerShown: false }} />
    </Context.Provider>
  );
}
