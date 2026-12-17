import type { Food } from "./core";
export type FoodActivity = { kind: "added" | "edited" | "removed"; food: Food };
export function foodActivity(before: Food[], after: Food[]): FoodActivity[] {
  const prior = new Map(before.map((f) => [f.id, f])),
    next = new Map(after.map((f) => [f.id, f]));
  const fields: (keyof Food)[] = [
    "name",
    "quantity",
    "expires",
    "ingredients",
    "location",
    "openedOn",
    "openedReminderOn",
    "estimatedPrice",
    "weightKg",
    "barcode",
  ];
  const events: FoodActivity[] = [];
  for (const food of after) {
    const old = prior.get(food.id);
    if (!old) events.push({ kind: "added", food });
    else if (fields.some((key) => old[key] !== food[key]))
      events.push({ kind: "edited", food });
  }
  for (const food of before)
    if (!next.has(food.id)) events.push({ kind: "removed", food });
  return events;
}
export function activityMessage(event: FoodActivity) {
  const name = event.food.name.slice(0, 100);
  return event.kind === "added"
    ? {
        title: "Food added to your fridge",
        body: `${name} · ${event.food.quantity}. Expiry: ${event.food.expires}.`,
      }
    : event.kind === "edited"
      ? {
          title: "Food updated",
          body: `${name} · ${event.food.quantity}. Expiry: ${event.food.expires}.`,
        }
      : {
          title: "Food removed from your fridge",
          body: `${name} was removed from your inventory.`,
        };
}
