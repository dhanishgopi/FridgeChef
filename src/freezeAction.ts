import { Alert } from "react-native";
import type { Food } from "./core";
import { freezeAdvice } from "./smartFood";

function pretty(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
function span(days: number) {
  return days >= 60 ? `about ${Math.round(days / 30)} months` : `${days} days`;
}

// Asks first, then moves the food to the Freezer with a longer date.
export function confirmFreeze(food: Food, updateFood: (food: Food) => Promise<void>, done?: () => void) {
  const advice = freezeAdvice(food);
  if (!advice.canFreeze) {
    Alert.alert(`Freezing ${food.name} isn't recommended`, advice.tip);
    return;
  }
  Alert.alert(
    `❄️ Freeze ${food.name}?`,
    `Moves it to the Freezer and keeps it until ${pretty(advice.newExpiry)} (${span(advice.days)}).\n\nHow: ${advice.tip}\n\nFreezer times are for best quality. Check the package for specific advice.`,
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Freeze it",
        onPress: () =>
          void updateFood({ ...food, location: "Freezer", expires: advice.newExpiry })
            .then(() => {
              Alert.alert("Saved from waste ❄️", `${food.name} is now in the Freezer until ${pretty(advice.newExpiry)}.`);
              done?.();
            })
            .catch((e) => Alert.alert("Could not freeze", String(e))),
      },
    ],
  );
}
