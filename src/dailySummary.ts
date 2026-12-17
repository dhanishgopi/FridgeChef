import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import type { Food } from "./core";
import { buildDailySummaries, summaryNow } from "./smartFood";

// One smart notification each morning instead of one alert per food.
const SETTING = "fridgechef-daily-summary";
const IDS = "fridgechef-daily-summary-ids";
const CHANNEL = "daily-summary";
let enabled = true;
let loaded = false;

export async function dailySummaryEnabled() {
  if (!loaded) {
    try {
      enabled = (await AsyncStorage.getItem(SETTING)) !== "off";
    } catch {
      enabled = true;
    }
    loaded = true;
  }
  return enabled;
}
// Synchronous view for the per-food reminder code (falls back to "on" before loading).
export function dailySummaryOnCached() {
  return enabled;
}

export async function setDailySummaryEnabled(value: boolean) {
  enabled = value;
  loaded = true;
  await AsyncStorage.setItem(SETTING, value ? "on" : "off");
}

async function channel() {
  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: "Daily food summary",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
    });
}

// Replaces the next two weeks of morning summaries. Called whenever food changes and on app start.
export async function refreshDailySummaries(foods: Food[], hour: number, minute: number) {
  let old: string[] = [];
  try {
    old = JSON.parse((await AsyncStorage.getItem(IDS)) || "[]");
  } catch {
    old = [];
  }
  await Promise.all(old.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
  await AsyncStorage.setItem(IDS, "[]");
  if (!(await dailySummaryEnabled())) return;
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) return;
  await channel();
  const ids: string[] = [];
  for (const summary of buildDailySummaries(foods, hour, minute)) {
    ids.push(
      await Notifications.scheduleNotificationAsync({
        content: { title: summary.title, body: summary.body, sound: "default", data: { kind: "daily-summary" } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: summary.date, channelId: CHANNEL },
      }),
    );
  }
  await AsyncStorage.setItem(IDS, JSON.stringify(ids));
}

// "Preview" button: today's summary in 5 seconds.
export async function sendSummaryPreview(foods: Food[]) {
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && !(await Notifications.requestPermissionsAsync()).granted)
    throw Error("Allow notifications in Android settings first.");
  await channel();
  const summary = summaryNow(foods);
  return Notifications.scheduleNotificationAsync({
    content: { title: summary.title, body: summary.body, sound: "default", data: { kind: "daily-summary" } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5, channelId: CHANNEL },
  });
}
