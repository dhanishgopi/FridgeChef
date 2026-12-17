import { Food, daysLeft, recipes } from "./core";

// ---------- Freeze it ----------
// Typical freezer times (good quality, not safety limits) and how to freeze each food.
const freezeRules: [RegExp, number | null, string][] = [
  [/lettuce|salad|cucumber|radish|mayonnaise|mayo|watermelon|sprout/, null, "Not good for freezing: it turns watery and limp. Use it today in a salad or sandwich."],
  [/\beggs?\b/, 120, "Don't freeze eggs in their shells. Crack them, beat lightly, and freeze in a sealed container."],
  [/minced|mince|keema|ground (?:beef|meat)/, 90, "Flatten in a freezer bag so it freezes and thaws quickly. Thaw in the fridge, then cook within 1 day."],
  [/chicken|turkey|poultry/, 180, "Wrap tightly or use a freezer bag with the air squeezed out. Thaw in the fridge and cook within 1 day."],
  [/beef|mutton|lamb|pork|meat|steak|sausage/, 120, "Wrap tightly to prevent freezer burn. Thaw in the fridge and cook within 1–2 days."],
  [/fish|salmon|tuna|prawn|shrimp|seafood/, 90, "Freeze in a sealed bag. Thaw in the fridge overnight and cook within 1 day."],
  [/bread|bun|pav|roti|chapati|paratha|tortilla|bagel/, 90, "Slice first, then freeze in a sealed bag — toast or heat slices straight from frozen."],
  [/milk/, 30, "Pour a little out to leave room for expansion. Shake well after thawing; best for cooking or tea."],
  [/cheese/, 90, "Grate or slice before freezing. It becomes crumbly, so use it for cooking."],
  [/paneer|tofu/, 90, "Cube it and freeze in a sealed box. Thaw in the fridge; texture becomes firmer."],
  [/butter|ghee/, 180, "Freeze in its wrapper inside a sealed bag."],
  [/yog(?:h)?urt|curd|dahi|cream/, 30, "Texture changes after thawing — use in smoothies, curries or baking."],
  [/banana/, 90, "Peel and slice, then freeze — perfect for smoothies and baking."],
  [/berr|grape|mango|pineapple|fruit|apple|peach/, 180, "Cut into pieces, freeze spread on a tray, then move to a bag so they don't stick."],
  [/spinach|kale|greens|methi|coriander|herb/, 180, "Blanch for 1–2 minutes, cool in cold water, squeeze dry and freeze in portions."],
  [/tomato/, 90, "Freeze whole or chopped. After thawing, use in sauces, soups and curries."],
  [/potato/, 180, "Raw potatoes go grainy — boil or roast them first, cool, then freeze."],
  [/broccoli|cauliflower|carrot|beans|peas|corn|pepper|capsicum|zucchini|vegetable|onion/, 240, "Chop and blanch for 2–3 minutes, cool quickly, dry, then freeze in bags."],
  [/rice|dal|curry|soup|stew|sauce|leftover|cooked|biryani|pasta/, 90, "Cool quickly and freeze within 2 hours of cooking. Reheat until steaming hot all the way through."],
];

export type FreezeAdvice = { canFreeze: boolean; days: number; tip: string; newExpiry: string };

function isoAfter(days: number, from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function freezeAdvice(food: Pick<Food, "name" | "expires">, now = new Date()): FreezeAdvice {
  const name = food.name.toLowerCase();
  const rule = freezeRules.find(([pattern]) => pattern.test(name));
  if (rule && rule[1] === null) return { canFreeze: false, days: 0, tip: rule[2], newExpiry: food.expires };
  const days = rule ? (rule[1] as number) : 60;
  const tip = rule ? rule[2] : "Wrap airtight or use a sealed container, and label it with today's date.";
  return { canFreeze: true, days, tip, newExpiry: isoAfter(days, now) };
}

// Freezing only helps food that is still in date.
export function canOfferFreeze(food: Food, now = new Date()) {
  const left = daysLeft(food.expires, now);
  return (food.location || "Fridge") !== "Freezer" && left >= 0 && left <= 3;
}

// ---------- Daily summary ----------
export type DailySummary = { date: Date; title: string; body: string };

function list(names: string[]) {
  const unique = [...new Set(names)];
  return unique.length > 3 ? unique.slice(0, 3).join(", ") + ` +${unique.length - 3} more` : unique.join(", ");
}

export function recipeIdea(names: string[]) {
  const lower = names.map((n) => n.toLowerCase());
  let best: { name: string; hits: number } | undefined;
  for (const recipe of recipes) {
    const hits = recipe.ingredients.filter((i) => lower.some((n) => n.includes(i) || i.includes(n))).length;
    if (hits && (!best || hits > best.hits)) best = { name: recipe.name, hits };
  }
  return best?.name;
}

// One message per morning, only on days when something needs using.
// Built ahead of time because Android can't run the app in the background every day.
export function buildDailySummaries(foods: Food[], hour: number, minute: number, days = 14, now = new Date()): DailySummary[] {
  const out: DailySummary[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, minute, 0, 0);
    if (day.getTime() <= now.getTime() + 60000) continue;
    const today = foods.filter((f) => daysLeft(f.expires, day) === 0);
    const tomorrow = foods.filter((f) => daysLeft(f.expires, day) === 1);
    const soon = [...today, ...tomorrow];
    if (!soon.length) continue;
    const parts: string[] = [];
    if (today.length) parts.push(`Today: ${list(today.map((f) => f.name))}.`);
    if (tomorrow.length) parts.push(`Tomorrow: ${list(tomorrow.map((f) => f.name))}.`);
    const idea = recipeIdea(soon.map((f) => f.name));
    parts.push(idea ? `Try: ${idea} 🍳` : "Open FridgeChef for a rescue recipe 🍳");
    out.push({
      date: day,
      title: `🌅 ${soon.length} food${soon.length === 1 ? "" : "s"} to use ${today.length ? "today" : "soon"}`,
      body: parts.join(" "),
    });
  }
  return out;
}

export function summaryNow(foods: Food[], now = new Date()) {
  const expired = foods.filter((f) => daysLeft(f.expires, now) < 0);
  const today = foods.filter((f) => daysLeft(f.expires, now) === 0);
  const soon = foods.filter((f) => daysLeft(f.expires, now) >= 1 && daysLeft(f.expires, now) <= 2);
  const parts: string[] = [];
  if (today.length) parts.push(`Today: ${list(today.map((f) => f.name))}.`);
  if (soon.length) parts.push(`Next 2 days: ${list(soon.map((f) => f.name))}.`);
  if (expired.length) parts.push(`${expired.length} expired item${expired.length === 1 ? "" : "s"} to check.`);
  const idea = recipeIdea([...today, ...soon].map((f) => f.name));
  if (idea) parts.push(`Try: ${idea} 🍳`);
  return {
    title: today.length + soon.length ? `🌅 ${today.length + soon.length} food${today.length + soon.length === 1 ? "" : "s"} to use soon` : "🌅 Your fridge is looking good",
    body: parts.join(" ") || "Nothing expires in the next two days. Nice work!",
  };
}
