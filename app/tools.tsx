import { Link, useLocalSearchParams } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ScrollView,
  View,
  Text,
  Button,
  Alert,
  Share,
  Switch,
  KeyboardAvoidingView,
  Platform,
  Linking,
  useWindowDimensions,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFridge } from "./_layout";
import { Field } from "../components/Field";
import { allowNotifications } from "../src/reminders";
import {
  exportBackup,
  exportCsv,
  parseBackup,
  missingIngredients,
} from "../src/features";
import { pickBackupFile, shareBackupFile } from "../src/backupFiles";
import { buildEmailReport, emailReport, lastEmailAddress, validEmail } from "../src/emailData";

type Page = "Shopping" | "Recipes" | "Backup" | "Reminders" | "Waste";
export default function Tools() {
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ page?: string }>();
  const store = useFridge(),
    [page, setPage] = useState<Page>(params.page === "Backup" ? "Backup" : "Shopping"),
    [busy, setBusy] = useState(false);
  const [name, setName] = useState(""),
    [backup, setBackup] = useState("");
  const [emailTo, setEmailTo] = useState("");
  useEffect(() => {
    void lastEmailAddress().then(setEmailTo);
  }, []);
  const [enabled, setEnabled] = useState(store.features.reminders.enabled);
  const [days, setDays] = useState(String(store.features.reminders.daysBefore)),
    [hour, setHour] = useState(String(store.features.reminders.hour)),
    [minute, setMinute] = useState(String(store.features.reminders.minute));
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    try {
      await operation();
    } catch (e) {
      Alert.alert(
        "Could not complete",
        e instanceof Error ? e.message : String(e),
      );
    } finally {
      setBusy(false);
    }
  }
  const card = {
    backgroundColor: "#f6f8f1",
    borderRadius: 16,
    padding: 18,
    marginVertical: 8,
  };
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
          Your food toolkit
        </Text>
        <Link
          href="/account"
          style={{ color: "#dce7cf", marginTop: 14, fontWeight: "800" }}
        >
          Account and optional sign-in
        </Link>
        <Link
          href="/chat"
          style={{ color: "#dce7cf", marginTop: 12, fontWeight: "800" }}
        >
          Fridge chatbot · private conversation on your phone
        </Link>
        <Link href="/advanced" style={{ color: "#dce7cf", marginVertical: 12 }}>
          Meal planner, serving sizes, allergy profile, barcode memory & history
        </Link>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 8,
            marginVertical: 18,
          }}
        >
          {(
            ["Shopping", "Recipes", "Backup", "Reminders", "Waste"] as Page[]
          ).map((tab) => (
            <Button
              key={tab}
              title={tab}
              color={page === tab ? "#63834b" : "#415649"}
              onPress={() => setPage(tab)}
            />
          ))}
        </View>
        {page === "Shopping" && (
          <>
            <Field
              label="Add a shopping item"
              placeholder="e.g. olive oil"
              value={name}
              onChangeText={setName}
            />
            <Button
              disabled={busy || !name.trim()}
              title="Add item"
              onPress={() =>
                run(async () => {
                  await store.addShopping([name]);
                  setName("");
                })
              }
            />
            {store.features.shopping.length === 0 && (
              <Text style={{ color: "#dce7cf", marginTop: 16 }}>
                Your shopping list is empty. Missing recipe ingredients can be
                added from Recipes.
              </Text>
            )}
            {store.features.shopping.map((item) => (
              <View key={item.id} style={card}>
                <Text
                  style={{
                    fontSize: 18,
                    textDecorationLine: item.checked ? "line-through" : "none",
                  }}
                >
                  {item.name}
                </Text>
                <Button
                  disabled={busy}
                  title={item.checked ? "Mark needed" : "Mark bought"}
                  onPress={() => run(() => store.toggleShopping(item.id))}
                />
                <Button
                  disabled={busy}
                  title="Remove"
                  onPress={() => run(() => store.removeShopping(item.id))}
                />
              </View>
            ))}
          </>
        )}
        {page === "Recipes" && (
          <>
            {store.features.favorites.length === 0 && (
              <Text style={{ color: "#dce7cf" }}>
                Create a recipe, then tap Save recipe to keep it here.
              </Text>
            )}
            {store.features.favorites.map((recipe) => (
              <View key={recipe.id} style={card}>
                <Text style={{ fontSize: 21, fontWeight: "700" }}>
                  {recipe.title}
                </Text>
                <Text selectable style={{ lineHeight: 24, marginVertical: 12 }}>
                  {recipe.text}
                </Text>
                <Button
                  title="Add missing ingredients to shopping"
                  disabled={busy}
                  onPress={() =>
                    run(() =>
                      store.addShopping(missingIngredients(recipe.text)),
                    )
                  }
                />
                <Button
                  title="Remove saved recipe"
                  disabled={busy}
                  onPress={() => run(() => store.removeRecipe(recipe.id))}
                />
              </View>
            ))}
          </>
        )}
        {page === "Backup" && (
          <>
            <View style={{ backgroundColor: "#24476b", borderRadius: 16, padding: 16, marginBottom: 14 }}>
              <Text style={{ color: "white", fontSize: 18, fontWeight: "900" }}>📧 Email my data</Text>
              <Text style={{ color: "#d4e6fa", lineHeight: 21, marginTop: 4 }}>
                Opens your email app (Gmail) with everything filled in. Check it, then tap Send. Free — no email service needed.
              </Text>
              <Field
                label="Send to (optional)"
                value={emailTo}
                onChangeText={setEmailTo}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="e.g. name@gmail.com"
              />
              <Button
                title="Email readable report"
                disabled={busy}
                onPress={() =>
                  run(async () => {
                    if (!validEmail(emailTo)) throw Error("Check the email address, or leave it empty.");
                    await emailReport(
                      buildEmailReport({ foods: store.foods, used: store.used, features: store.features }),
                      emailTo,
                    );
                  })
                }
              />
              <View style={{ height: 8 }} />
              <Button
                title="Email full backup file (choose Gmail)"
                disabled={busy}
                onPress={() =>
                  run(async () => {
                    await shareBackupFile(
                      exportBackup({ foods: store.foods, used: store.used, features: store.features }),
                    );
                  })
                }
              />
              <Text style={{ color: "#d4e6fa", fontSize: 12, marginTop: 8, lineHeight: 17 }}>
                The report lists your foods, expiry dates, shopping list and saved recipes. The backup file contains everything and can be restored later. Pick Gmail in the share menu to attach it to an email.
              </Text>
            </View>
            <Text style={{ color: "#dce7cf", lineHeight: 23 }}>
              Save a backup file to OneDrive or another app. JSON contains inventory, usage,
              favourites, shopping, waste and reminder preferences. CSV contains
              the current food list. Restore by choosing a backup file, reviewing
              it, then confirming replacement. Saving to OneDrive requires its app
              and your Microsoft sign-in; FridgeChef does not upload automatically.
            </Text>
            <Button
              title="View JSON backup"
              onPress={() =>
                setBackup(
                  exportBackup({
                    foods: store.foods,
                    used: store.used,
                    features: store.features,
                  }),
                )
              }
            />
            <Button
              title="Save backup file (OneDrive or Files)"
              onPress={() =>
                run(async () => {
                  await shareBackupFile(
                    exportBackup({
                      foods: store.foods,
                      used: store.used,
                      features: store.features,
                    }),
                  );
                })
              }
            />
            <Button
              title="Choose backup file to restore"
              disabled={busy}
              onPress={() =>
                run(async () => {
                  const text = await pickBackupFile();
                  if (text === null) return;
                  parseBackup(text);
                  setBackup(text);
                  Alert.alert(
                    "Backup loaded",
                    "Review it below, then tap Restore JSON backup to replace your current data.",
                  );
                })
              }
            />
            <Button
              title="Share food list as CSV text"
              onPress={() =>
                run(async () => {
                  await Share.share({
                    message: exportCsv(store.foods),
                    title: "FridgeChef food list",
                  });
                })
              }
            />
            <Field
              label="View or paste a JSON backup"
              multiline
              value={backup}
              onChangeText={setBackup}
              style={{ minHeight: 220, textAlignVertical: "top" }}
            />
            <Button
              title="Restore JSON backup"
              disabled={busy || !backup.trim()}
              onPress={() => {
                try {
                  const parsed = parseBackup(backup);
                  Alert.alert(
                    "Replace saved data?",
                    "Restore " +
                      parsed.foods.length +
                      " foods and the backup history. Export your current data first if you need to keep it.",
                    [
                      { text: "Cancel" },
                      {
                        text: "Replace with backup",
                        onPress: () =>
                          run(async () => {
                            await store.restore(backup);
                            Alert.alert("Restored", "Backup data restored.");
                          }),
                      },
                    ],
                  );
                } catch (e) {
                  Alert.alert("Invalid backup", String(e));
                }
              }}
            />
          </>
        )}
        {page === "Reminders" && (
          <>
            <Text style={{ color: "#dce7cf", lineHeight: 23 }}>
              Choose when expiry reminders should arrive. Saving reschedules
              reminders for your current foods. Android notification permission
              is required. By default, reminders arrive one day before expiry at
              09:00. Food added after the reminder time receives a prompt
              near-expiry alert instead of missing it.
            </Text>
            <Text
              style={{ color: "#dce7cf", lineHeight: 23, marginVertical: 12 }}
            >
              Adding, editing and removing food also sends a Food updates
              notification. Android permission and notification-channel settings
              control whether alerts appear.
            </Text>
            <Button
              title="Allow notifications"
              onPress={() =>
                void run(async () => {
                  if (await allowNotifications())
                    Alert.alert(
                      "Notifications enabled",
                      "Food updates and scheduled expiry alerts can now be delivered. Save reminder preferences below to schedule current foods.",
                    );
                  else
                    Alert.alert(
                      "Notifications are off",
                      "Enable FridgeChef notifications in Android settings.",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Open settings",
                          onPress: () => void Linking.openSettings(),
                        },
                      ],
                    );
                })
              }
            />
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 18,
                marginVertical: 12,
              }}
            >
              <Text style={{ color: "#f4f0df" }}>Enable reminders</Text>
              <Switch value={enabled} onValueChange={setEnabled} />
            </View>
            <Field
              label="Days before expiry · 0 to 30"
              value={days}
              onChangeText={setDays}
              keyboardType="number-pad"
            />
            <Field
              label="Hour · 0 to 23"
              value={hour}
              onChangeText={setHour}
              keyboardType="number-pad"
            />
            <Field
              label="Minute · 0 to 59"
              value={minute}
              onChangeText={setMinute}
              keyboardType="number-pad"
            />
            <Button
              disabled={busy}
              title="Save reminder preferences"
              onPress={() =>
                run(async () => {
                  if (!days.trim() || !hour.trim() || !minute.trim())
                    throw Error("Complete all reminder fields.");
                  await store.setReminders({
                    enabled,
                    daysBefore: Number(days),
                    hour: Number(hour),
                    minute: Number(minute),
                  });
                  Alert.alert("Saved", "Reminder preferences saved.");
                })
              }
            />
          </>
        )}
        {page === "Waste" && (
          <>
            <Text style={{ color: "#dce7cf", lineHeight: 23 }}>
              {store.features.waste.length} items recorded as discarded. Value:{" "}
              {store.features.waste
                .reduce((sum, item) => sum + item.estimatedPrice, 0)
                .toFixed(2)}
              . Weight:{" "}
              {store.features.waste
                .reduce((sum, item) => sum + item.weightKg, 0)
                .toFixed(2)}{" "}
              kg.
            </Text>
            {store.features.waste.map((item) => (
              <View key={item.id} style={card}>
                <Text style={{ fontSize: 19, fontWeight: "700" }}>
                  {item.name}
                </Text>
                <Text>
                  {item.quantity} · {item.reason}
                </Text>
                <Text>{new Date(item.discardedAt).toLocaleDateString()}</Text>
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
