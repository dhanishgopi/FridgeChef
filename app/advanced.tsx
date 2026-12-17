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
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFridge } from "./_layout";
import { Field } from "../components/Field";
import {
  advancedState,
  weekDates,
  recipeServings,
  scaleRecipe,
  consumptionSummary,
  allergyMatches,
} from "../src/advanced";
type Page = "Planner" | "Servings" | "Allergies" | "Barcodes" | "History";
export default function Advanced() {
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const insets = useSafeAreaInsets();
  const store = useFridge(),
    state = advancedState(store.features.advanced);
  const today = new Date();
  const localDate = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");
  const [page, setPage] = useState<Page>("Planner"),
    [week, setWeek] = useState(localDate),
    [date, setDate] = useState(localDate);
  const [allergies, setAllergies] = useState(state.allergies.join(", "));
  const [selected, setSelected] = useState(
      store.features.favorites[0]?.id || "",
    ),
    [base, setBase] = useState("1"),
    [servings, setServings] = useState("2"),
    [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const favorite = store.features.favorites.find(
    (item) => item.id === selected,
  );
  const text = { color: "#dce7cf", lineHeight: 23 },
    card = {
      backgroundColor: "#f6f8f1",
      padding: 18,
      borderRadius: 16,
      marginVertical: 8,
    };
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    try {
      await operation();
    } catch (e) {
      Alert.alert("Check details", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  function recipe() {
    if (!favorite) throw Error("Save a recipe first, then select it.");
    if (!base.trim() || !servings.trim())
      throw Error("Enter the original and desired servings.");
    return scaleRecipe(favorite.text, Number(base), Number(servings));
  }
  let days: string[] = [];
  try {
    days = weekDates(week);
  } catch {}
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: "#19251e" }}
      behavior={Platform.OS === "ios" ? "padding" : landscape ? "height" : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: 22,
          paddingLeft: 22 + insets.left,
          paddingRight: 22 + insets.right,
          paddingTop: landscape ? 12 : 55,
          paddingBottom: 60,
          maxWidth: landscape ? 760 : undefined,
          width: "100%",
          alignSelf: "center",
        }}
      >
        <Text style={{ color: "#f4f0df", fontSize: 28, fontWeight: "800" }}>
          Meal planning & profile
        </Text>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 8,
            marginVertical: 18,
          }}
        >
          {(
            [
              "Planner",
              "Servings",
              "Allergies",
              "Barcodes",
              "History",
            ] as Page[]
          ).map((value) => (
            <Button
              key={value}
              title={value}
              color={page === value ? "#63834b" : "#415649"}
              onPress={() => setPage(value)}
            />
          ))}
        </View>
        {(page === "Planner" || page === "Servings") && (
          <>
            <Text style={text}>
              Select a saved recipe. Set its original servings before adjusting
              quantities. Cooking times and quantities without a recognised
              number need your review.
            </Text>
            {store.features.favorites.length === 0 && (
              <Text style={text}>
                Your saved recipes are empty. Generate and save a recipe from
                Recipes first.
              </Text>
            )}
            {store.features.favorites.map((item) => (
              <Button
                key={item.id}
                title={(selected === item.id ? "✓ " : "") + item.title}
                onPress={() => {
                  setSelected(item.id);
                  setBase(String(recipeServings(item.text)));
                  setPreview("");
                }}
              />
            ))}
            <Field
              label="Original servings"
              value={base}
              onChangeText={setBase}
              keyboardType="number-pad"
            />
            <Field
              label="Desired servings · 1 to 12"
              value={servings}
              onChangeText={setServings}
              keyboardType="number-pad"
            />
            <Button
              disabled={busy || !favorite}
              title="Preview adjusted recipe"
              onPress={() => {
                try {
                  const value = recipe();
                  setPreview(value.text);
                  if (value.unscaled.length)
                    Alert.alert(
                      "Review quantities",
                      "Some ingredient amounts could not be scaled:\n" +
                        value.unscaled.join("\n"),
                    );
                } catch (e) {
                  Alert.alert("Check servings", String(e));
                }
              }}
            />
            {preview !== "" && (
              <View style={card}>
                <Text selectable style={{ lineHeight: 24 }}>
                  {preview}
                </Text>
                <Button
                  title="Save adjusted recipe"
                  disabled={busy}
                  onPress={() => run(() => store.saveRecipe(preview))}
                />
              </View>
            )}
          </>
        )}
        {page === "Planner" && (
          <>
            <Field
              label="Week starting · YYYY-MM-DD"
              value={week}
              onChangeText={setWeek}
            />
            {!days.length && (
              <Text style={text}>Enter a valid week-start date.</Text>
            )}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {days.map((day) => (
                <Button
                  key={day}
                  title={day.slice(5)}
                  color={day === date ? "#63834b" : "#415649"}
                  onPress={() => setDate(day)}
                />
              ))}
            </View>
            <Field
              label="Meal date · YYYY-MM-DD"
              value={date}
              onChangeText={setDate}
            />
            <Button
              title="Add selected recipe to this date"
              disabled={busy || !favorite}
              onPress={() =>
                run(async () => {
                  const value = recipe();
                  if (
                    value.unscaled.length &&
                    Number(base) !== Number(servings)
                  )
                    throw Error(
                      "Review the recipe preview. Some quantities are missing or unsupported; edit the original recipe or use an unscaled serving count.",
                    );
                  await store.planMeal({
                    date,
                    title: favorite!.title,
                    recipe: value.text,
                    servings: Number(servings),
                  });
                  Alert.alert("Planned", "Meal saved for " + date);
                })
              }
            />
            {state.meals
              .filter((meal) => days.includes(meal.date))
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((meal) => (
                <View key={meal.id} style={card}>
                  <Text style={{ fontSize: 19, fontWeight: "700" }}>
                    {meal.date} · {meal.title}
                  </Text>
                  <Text>{meal.servings} servings</Text>
                  <Text
                    selectable
                    style={{ lineHeight: 24, marginVertical: 10 }}
                  >
                    {meal.recipe}
                  </Text>
                  {allergyMatches(meal.recipe, state.allergies).length > 0 && (
                    <Text style={{ color: "#ac4d3e" }}>
                      Review allergy keywords:{" "}
                      {allergyMatches(meal.recipe, state.allergies).join(", ")}
                    </Text>
                  )}
                  <Button
                    title="Remove meal plan"
                    disabled={busy}
                    onPress={() => run(() => store.removeMeal(meal.id))}
                  />
                </View>
              ))}
          </>
        )}
        {page === "Allergies" && (
          <>
            <Text style={text}>
              Save ingredient keywords to flag for review, separated by commas.
              Matching is a limited text check and can miss allergens, synonyms
              and cross-contact information. Read the original label and confirm
              dietary suitability.
            </Text>
            <Field
              label="Allergy keywords · e.g. milk, peanut, egg"
              value={allergies}
              onChangeText={setAllergies}
            />
            <Button
              title="Save profile"
              disabled={busy}
              onPress={() =>
                run(async () => {
                  await store.setAllergies(allergies.split(","));
                  Alert.alert("Saved", "Allergy keyword profile saved.");
                })
              }
            />
          </>
        )}
        {page === "Barcodes" && (
          <>
            <Text style={text}>
              Confirmed product names and ingredients remain here after stock is
              removed. Each new purchase still needs its own expiry and
              quantity.
            </Text>
            {state.barcodes.length === 0 && (
              <Text style={text}>
                Save food with a scanned barcode to remember it.
              </Text>
            )}
            {state.barcodes.map((product) => (
              <View key={product.barcode} style={card}>
                <Text style={{ fontSize: 19, fontWeight: "700" }}>
                  {product.name}
                </Text>
                <Text selectable>{product.barcode}</Text>
                <Text>
                  {product.ingredients || "No ingredient list recorded"}
                </Text>
                <Button
                  title="Forget this product"
                  disabled={busy}
                  onPress={() =>
                    Alert.alert(
                      "Forget barcode?",
                      "Existing food entries remain available.",
                      [
                        { text: "Cancel" },
                        {
                          text: "Forget",
                          onPress: () =>
                            run(() => store.forgetBarcode(product.barcode)),
                        },
                      ],
                    )
                  }
                />
              </View>
            ))}
          </>
        )}
        {page === "History" && (
          <>
            <Text style={text}>
              Counts represent recorded usage and discard events. Partial
              consumption can create multiple usage events. Weight values are
              your estimates.
            </Text>
            {consumptionSummary(store.used, store.features.waste).map((row) => (
              <View key={row.name} style={card}>
                <Text style={{ fontSize: 19, fontWeight: "700" }}>
                  {row.name}
                </Text>
                <Text>
                  {row.uses} uses · {row.discards} discards
                </Text>
                <Text>
                  Used {row.usedKg.toFixed(2)} kg · discarded{" "}
                  {row.discardedKg.toFixed(2)} kg
                </Text>
              </View>
            ))}
            <Text style={[text, { fontSize: 21, marginTop: 20 }]}>
              Recent usage
            </Text>
            {[...store.used]
              .sort((a, b) => b.usedAt - a.usedAt)
              .slice(0, 50)
              .map((item, index) => (
                <View key={item.id + "-" + index} style={card}>
                  <Text>
                    {item.name} · {item.quantity || "Quantity not recorded"}
                  </Text>
                  <Text>{new Date(item.usedAt).toLocaleString()}</Text>
                </View>
              ))}
          </>
        )}
        <View style={{ marginTop: 24 }}>
          <Button
            title="Back to fridge"
            disabled={busy}
            onPress={() => router.back()}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
