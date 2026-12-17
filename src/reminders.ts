import * as Notifications from "expo-notifications";
import type { Food } from "./core";
import { defaultReminders, ReminderSettings } from "./features";
import { Platform } from "react-native";
import { foodActivity, activityMessage } from "./foodActivity";
import { dailySummaryOnCached } from "./dailySummary";
const EXPIRY_CHANNEL = "expiry-reminders",
  ACTIVITY_CHANNEL = "food-updates";
export async function allowNotifications() {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(EXPIRY_CHANNEL, {
      name: "Food expiry reminders",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
    });
    await Notifications.setNotificationChannelAsync(ACTIVITY_CHANNEL, {
      name: "Food added, edited and removed",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (current.canAskAgain === false) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}
export function expiryPlan(
  food: Food,
  settings: ReminderSettings,
  now = new Date(),
) {
  if (!settings.enabled) return;
  const date = new Date(food.expires + "T00:00:00");
  if (!Number.isFinite(date.getTime())) return;
  date.setHours(settings.hour, settings.minute, 0, 0);
  date.setDate(date.getDate() - settings.daysBefore);
  if (date.getTime() > now.getTime())
    return { date, days: settings.daysBefore };
  const expiry = new Date(food.expires + "T00:00:00");
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round(
    (Date.UTC(expiry.getFullYear(), expiry.getMonth(), expiry.getDate()) -
      Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) /
      86400000,
  );
  // If added after today's reminder time, don't silently miss a near-expiry alert.
  if (days >= 0 && days <= settings.daysBefore)
    return { date: new Date(now.getTime() + 5000), days };
}
export async function notifyFoodActivity(before: Food[], after: Food[]) {
  const events = foodActivity(before, after);
  if (!events.length) return;
  if (!(await allowNotifications())) return;
  for (const event of events)
    await Notifications.scheduleNotificationAsync({
      content: {
        ...activityMessage(event),
        sound: "default",
        data: { foodId: event.food.id, kind: event.kind },
      },
      trigger:
        Platform.OS === "android" ? { channelId: ACTIVITY_CHANNEL } : null,
    });
}
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});
export async function scheduleExpiry(
  food: Food,
  settings: ReminderSettings = defaultReminders,
): Promise<string | undefined> {
  const plan = expiryPlan(food, settings);
  if (!plan) return undefined;
  // The daily morning summary already covers the next two weeks; avoid a second alert per food.
  if (dailySummaryOnCached() && plan.date.getTime() < Date.now() + 13 * 86400000) return undefined;
  if (!(await allowNotifications())) return undefined;
  return Notifications.scheduleNotificationAsync({
    content: {
      title: "Use this food soon",
      body:
        food.name +
        (plan.days === 0
          ? " expires today."
          : " expires in " + plan.days + " day(s)."),
      sound: "default",
      data: { foodId: food.id, kind: "expiry" },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: plan.date,
      channelId: EXPIRY_CHANNEL,
    },
  });
}
export async function cancelExpiry(id?: string) {
  if (id) await Notifications.cancelScheduledNotificationAsync(id);
}
export async function sendTestReminder() {
  if (!(await allowNotifications()))
    throw Error("Allow notifications in Android settings first.");
  return Notifications.scheduleNotificationAsync({
    content: {
      title: "FridgeChef reminder test",
      body: "Notifications are working. Your expiry reminders use this same notification service.",
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 10,
      channelId: EXPIRY_CHANNEL,
    },
  });
}
export async function scheduleOpenedReminder(
  food: Food,
  settings: ReminderSettings = defaultReminders,
) {
  if (!settings.enabled || !food.openedOn || !food.openedReminderOn)
    return undefined;
  const date = new Date(food.openedReminderOn + "T00:00:00");
  date.setHours(settings.hour, settings.minute, 0, 0);
  if (date.getTime() <= Date.now()) return undefined;
  if (!(await allowNotifications())) return undefined;
  return Notifications.scheduleNotificationAsync({
    content: {
      title: "Opened food reminder",
      body:
        "Review " +
        food.name +
        ", opened on " +
        food.openedOn +
        ". Follow the package instructions.",
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date,
      channelId: EXPIRY_CHANNEL,
    },
  });
}
