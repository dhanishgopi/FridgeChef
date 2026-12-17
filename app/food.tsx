import React, { useState } from "react";
import {
  ScrollView,
  View,
  Text,
  Button,
  Alert,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from "react-native";
import { useLocalSearchParams, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFridge } from "./_layout";
import { Field } from "../components/Field";
import { Location } from "../src/advanced";
import { validateFood } from "../src/features";
import { TouchableOpacity } from "react-native";
import { freezeAdvice } from "../src/smartFood";
import { confirmFreeze } from "../src/freezeAction";
import { daysLeft } from "../src/core";

export default function FoodDetails() {
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useFridge(),
    food = store.foods.find((item) => item.id === id);
  const [name, setName] = useState(food?.name || ""),
    [quantity, setQuantity] = useState(food?.quantity || "");
  const [expires, setExpires] = useState(food?.expires || ""),
    [ingredients, setIngredients] = useState(food?.ingredients || "");
  const [price, setPrice] = useState(String(food?.estimatedPrice || 0)),
    [weight, setWeight] = useState(String(food?.weightKg || 0));
  const [location, setLocation] = useState<Location>(
    food?.location || "Fridge",
  );
  const [openedOn, setOpenedOn] = useState(food?.openedOn || ""),
    [openedReminderOn, setOpenedReminderOn] = useState(
      food?.openedReminderOn || "",
    );
  const [amount, setAmount] = useState(""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false);
  async function action(operation: () => Promise<void>) {
    setBusy(true);
    try {
      await operation();
      router.back();
    } catch (e) {
      Alert.alert("Check food", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  if (!food)
    return (
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 60 }}>
        <Text>This food is no longer in your fridge.</Text>
        <Button title="Back" onPress={() => router.back()} />
      </ScrollView>
    );
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: "#19251e" }}
      behavior={Platform.OS === "ios" ? "padding" : landscape ? "height" : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: 24,
          paddingLeft: 24 + insets.left,
          paddingRight: 24 + insets.right,
          paddingTop: landscape ? 12 : 55,
          paddingBottom: 60,
          maxWidth: landscape ? 760 : undefined,
          width: "100%",
          alignSelf: "center",
        }}
      >
        <Text style={{ fontSize: 28, color: "#f4f0df", fontWeight: "800" }}>
          Edit food
        </Text>
        {(food.location || "Fridge") !== "Freezer" && daysLeft(food.expires) >= 0 && (
          <TouchableOpacity
            onPress={() => confirmFreeze(food, store.updateFood, () => router.back())}
            disabled={busy}
            style={{ backgroundColor: "#24476b", borderRadius: 18, padding: 16, marginVertical: 14 }}
            accessibilityRole="button"
          >
            <Text style={{ color: "white", fontSize: 18, fontWeight: "900" }}>❄️ Freeze it</Text>
            <Text style={{ color: "#d4e6fa", marginTop: 4, lineHeight: 20 }}>
              {freezeAdvice(food).canFreeze
                ? `Keeps for about ${freezeAdvice(food).days >= 60 ? Math.round(freezeAdvice(food).days / 30) + " months" : freezeAdvice(food).days + " days"} in the freezer instead of going to waste.`
                : "Tap for advice — this food doesn't freeze well."}
            </Text>
          </TouchableOpacity>
        )}
        <View style={{ gap: 8, marginVertical: 12 }}>
          {(["Fridge", "Freezer", "Pantry"] as Location[]).map((value) => (
            <Button
              key={value}
              title={(location === value ? "✓ " : "") + value}
              onPress={() => setLocation(value)}
            />
          ))}
        </View>
        <Field
          label="Opened date · YYYY-MM-DD, optional"
          value={openedOn}
          onChangeText={setOpenedOn}
        />
        <Field
          label="Opened-food reminder date · optional"
          value={openedReminderOn}
          onChangeText={setOpenedReminderOn}
        />
        <Text style={{ color: "#dce7cf", lineHeight: 22 }}>
          Choose an opened-food reminder from the package instructions. It is a
          reminder to review the food.
        </Text>
        <Field label="Food name" value={name} onChangeText={setName} />
        <Field
          label="Quantity remaining · e.g. 6 eggs or 500 g"
          value={quantity}
          onChangeText={setQuantity}
        />
        <Field
          label="Expiry · YYYY-MM-DD"
          value={expires}
          onChangeText={(v) => {
            const d = v.replace(/\D/g, "").slice(0, 8);
            setExpires(
              [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8)]
                .filter(Boolean)
                .join("-"),
            );
          }}
          keyboardType="number-pad"
        />
        <Field
          label="Ingredients"
          value={ingredients}
          onChangeText={setIngredients}
        />
        <Field
          label="Estimated price of remaining food"
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
        />
        <Field
          label="Weight of remaining food · kg"
          value={weight}
          onChangeText={setWeight}
          keyboardType="decimal-pad"
        />
        <Button
          title="Save changes"
          disabled={busy}
          onPress={() =>
            action(async () => {
              const edited = {
                ...food,
                location,
                openedOn: openedOn || undefined,
                openedReminderOn: openedReminderOn || undefined,
                name: name.trim(),
                quantity: quantity.trim(),
                expires,
                ingredients,
                estimatedPrice: Number(price),
                weightKg: Number(weight),
              };
              validateFood(edited);
              await store.updateFood(edited);
            })
          }
        />
        <Text
          style={{
            color: "#f4f0df",
            fontSize: 22,
            fontWeight: "700",
            marginTop: 30,
          }}
        >
          Use part of this food
        </Text>
        <Text style={{ color: "#dce7cf", marginVertical: 10 }}>
          Use the same unit as the saved quantity. For 6 eggs, enter 2 to leave
          4 eggs. Price and weight estimates are split proportionally.
        </Text>
        <Field
          label="Amount used"
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
        />
        <Button
          title="Record amount used"
          disabled={busy}
          onPress={() => action(() => store.markUsed(food.id, Number(amount)))}
        />
        <Text
          style={{
            color: "#f4f0df",
            fontSize: 22,
            fontWeight: "700",
            marginTop: 30,
          }}
        >
          Record discarded food
        </Text>
        <Field
          label="Reason · e.g. spoiled, leftovers"
          value={reason}
          onChangeText={setReason}
        />
        <Button
          title="Discard all remaining food"
          disabled={busy}
          color="#ac4d3e"
          onPress={() =>
            Alert.alert(
              "Record waste?",
              "This removes the remaining food and records its quantity and estimates in waste history.",
              [
                { text: "Cancel" },
                {
                  text: "Record waste",
                  onPress: () => action(() => store.discard(food.id, reason)),
                },
              ],
            )
          }
        />
        <Button title="Cancel" disabled={busy} onPress={() => router.back()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
