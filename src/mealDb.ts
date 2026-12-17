import { ingredientName, recipeMissing } from "./recipeOutput";

type Meal = Record<string, unknown>;
type Fetcher = typeof fetch;
const base = "https://www.themealdb.com/api/json/v1/1/";

async function getJson(url: string, fetcher: Fetcher) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetcher(url, { signal: controller.signal });
    if (!response.ok) throw Error("Recipe database unavailable");
    return (await response.json()) as { meals?: Meal[] | null };
  } finally {
    clearTimeout(timer);
  }
}

// Optional online fallback for educational use. No account, laptop or paid API is needed.
export async function findOnlineRecipe(
  requested: string,
  availableNames: string[],
  fetcher: Fetcher = fetch,
) {
  if (!/^[a-z -]{3,40}$/i.test(requested)) return undefined;
  const found = await getJson(base + "filter.php?i=" + encodeURIComponent(requested), fetcher);
  // Some meals are indexed by title but not by the ingredient filter.
  const titled = found.meals?.length ? { meals: [] as Meal[] } :
    await getJson(base + "search.php?s=" + encodeURIComponent(requested), fetcher);
  const seen = new Set<string>();
  const options = [...(found.meals || []), ...(titled.meals || [])]
    .filter((m) => typeof m.idMeal === "string" && typeof m.strMeal === "string" &&
      !seen.has(String(m.idMeal)) && !!seen.add(String(m.idMeal)))
    .sort((a, b) => {
      const rank = (meal: Meal) => {
        const title = String(meal.strMeal).toLowerCase();
        return (title.startsWith(requested) ? 2 : title.includes(requested) ? 1 : 0);
      };
      return rank(b) - rank(a);
    })
    .slice(0, 3);
  for (const option of options) {
    const detail = await getJson(base + "lookup.php?i=" + encodeURIComponent(String(option.idMeal)), fetcher);
    const meal = detail.meals?.[0];
    if (!meal || typeof meal.strInstructions !== "string" || meal.strInstructions.trim().length < 100) continue;
    const names: string[] = [];
    const ingredients: string[] = [];
    for (let i = 1; i <= 20; i++) {
      const name = String(meal[`strIngredient${i}`] || "").trim();
      if (!name) continue;
      const measure = String(meal[`strMeasure${i}`] || "").trim();
      names.push(name);
      ingredients.push((measure ? measure + " " : "") + name);
    }
    if (!names.some((name) => (" " + ingredientName(name) + " ").includes(" " + requested + " "))) continue;
    const missing = Array.from(new Map(recipeMissing(names, availableNames)
      .map((name) => [ingredientName(name), name] as const)).values());
    return String(meal.strMeal || requested) +
      "\n\nOnline recipe from TheMealDB. Internet required. Measures and serving size are as published; review ingredients, allergies and cooking instructions before use." +
      "\n\nIngredients\n" + ingredients.map((item) => "• " + item).join("\n") +
      "\n\nCooking steps\n" + meal.strInstructions.trim().slice(0, 3500) +
      "\n\nMissing ingredients\n" + (missing.join(", ") || "None") +
      "\n\nSource: TheMealDB · " + base + "lookup.php?i=" + option.idMeal;
  }
  return undefined;
}
