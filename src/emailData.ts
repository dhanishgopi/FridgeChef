import { Linking } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { daysLeft, type Food, type UsedFood } from "./core";
import type { Features } from "./features";

// Emailing uses the phone's own mail app (Gmail etc.), so it is free and needs no email service.
const LAST_ADDRESS = "fridgechef-email-to";

export async function lastEmailAddress() {
  try {
    return (await AsyncStorage.getItem(LAST_ADDRESS)) || "";
  } catch {
    return "";
  }
}

export function validEmail(value: string) {
  return value.trim() === "" || /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(value.trim());
}

function pretty(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function when(left: number) {
  if (left < 0) return `expired ${-left} day${left === -1 ? "" : "s"} ago`;
  if (left === 0) return "expires today";
  if (left === 1) return "expires tomorrow";
  return `in ${left} days`;
}

// A plain-text report that reads well in any email app.
export function buildEmailReport(data: { foods: Food[]; used: UsedFood[]; features: Features }, now = new Date()) {
  const foods = [...data.foods].sort((a, b) => a.expires.localeCompare(b.expires));
  const left = (f: Food) => daysLeft(f.expires, now);
  const expired = foods.filter((f) => left(f) < 0);
  const soon = foods.filter((f) => left(f) >= 0 && left(f) <= 2);
  const fresh = foods.filter((f) => left(f) > 2);
  const line = (f: Food) =>
    `• ${f.name} — ${f.quantity} · ${f.location || "Fridge"} · ${pretty(f.expires)} (${when(left(f))})`;
  const section = (title: string, items: Food[]) =>
    items.length ? [`${title} (${items.length})`, ...items.map(line), ""] : [];
  const month = data.used.filter((u) => {
    const d = new Date(u.usedAt);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  });
  const shopping = data.features.shopping.filter((s) => !s.checked);
  return [
    `FridgeChef — my food data`,
    `Exported ${now.toLocaleString()}`,
    "",
    `SUMMARY`,
    `${foods.length} foods tracked: ${fresh.length} fresh, ${soon.length} use soon, ${expired.length} expired.`,
    `Used this month: ${month.length} item${month.length === 1 ? "" : "s"}. Recorded as wasted: ${data.features.waste.length}.`,
    "",
    ...section("USE SOON", soon),
    ...section("FRESH", fresh),
    ...section("EXPIRED — check before eating", expired),
    ...(shopping.length ? [`SHOPPING LIST (${shopping.length})`, ...shopping.map((s) => `• ${s.name}`), ""] : []),
    ...(data.features.favorites.length
      ? [`SAVED RECIPES (${data.features.favorites.length})`, ...data.features.favorites.map((r) => `• ${r.title}`), ""]
      : []),
    "—",
    "Sent from FridgeChef. All data is stored on my phone; this email was created by me.",
  ].join("\n");
}

// Opens the phone's email app with the address, subject and report already filled in.
export async function emailReport(report: string, to: string) {
  const address = to.trim();
  if (!validEmail(address)) throw Error("Check the email address.");
  if (address) await AsyncStorage.setItem(LAST_ADDRESS, address).catch(() => {});
  const body = report.length > 15000 ? report.slice(0, 15000) + "\n\n…(shortened — use the backup file for everything)" : report;
  const url =
    "mailto:" + encodeURIComponent(address) +
    "?subject=" + encodeURIComponent("FridgeChef — my food data (" + new Date().toISOString().slice(0, 10) + ")") +
    "&body=" + encodeURIComponent(body);
  try {
    await Linking.openURL(url);
  } catch {
    throw Error("No email app found. Install or set up Gmail, then try again.");
  }
}
