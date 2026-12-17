// Barcode helpers and online product lookup (Open Food Facts, then UPCitemdb's free trial API).

// GTIN (EAN-8, UPC-A, EAN-13, ITF-14) check digit. Rejects most misreads from a moving camera.
export function validGtin(code: string) {
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  const digits = code.split("").map(Number);
  const check = digits.pop()!;
  const sum = digits
    .reverse()
    .reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

// UPC-E (8 digits starting 0/1) → UPC-A, so it can be checked and looked up.
export function expandUpcE(code: string) {
  if (!/^[01]\d{7}$/.test(code)) return code;
  const [n, d1, d2, d3, d4, d5, d6, check] = code.split("");
  const body =
    d6 === "0" || d6 === "1" || d6 === "2"
      ? d1 + d2 + d6 + "0000" + d3 + d4 + d5
      : d6 === "3"
        ? d1 + d2 + d3 + "00000" + d4 + d5
        : d6 === "4"
          ? d1 + d2 + d3 + d4 + "00000" + d5
          : d1 + d2 + d3 + d4 + d5 + "0000" + d6;
  const upcA = n + body + check;
  return validGtin(upcA) ? upcA : code;
}

export function normaliseBarcode(raw: string, type = "") {
  const code = raw.trim().replace(/\s+/g, "");
  return /upc_e/i.test(type) ? expandUpcE(code) : code;
}

// Typical unopened shelf life, used only to pre-fill a date the user must check.
const shelfLife: [RegExp, number, string][] = [
  [/frozen|ice.?cream/, 90, "frozen food"],
  [/fresh.?meat|chicken|beef|pork|mutton|lamb|sausage|poultry|minced/, 2, "fresh meat"],
  [/fish|seafood|prawn|shrimp/, 2, "fish"],
  [/milk(?!.?powder)|dairy.?drink|buttermilk|lassi/, 5, "milk"],
  [/yog(?:h)?urt|curd|dahi/, 10, "yogurt"],
  [/paneer|cream(?!.?biscuit)/, 7, "fresh dairy"],
  [/cheese/, 21, "cheese"],
  [/butter|ghee/, 60, "butter"],
  [/bread|bun|bakery|cake|pav/, 4, "bread"],
  [/egg/, 21, "eggs"],
  [/juice|smoothie/, 7, "juice"],
  [/salad|fresh.?vegetable|leafy|spinach|lettuce/, 4, "fresh vegetables"],
  [/fruit|vegetable|produce/, 6, "fresh produce"],
  [/tofu|hummus|dip|chutney/, 7, "chilled food"],
  [/biscuit|cookie|snack|chips|crisps|namkeen|cracker/, 90, "snacks"],
  [/chocolate|confection|candy|sweet/, 180, "sweets"],
  [/sauce|ketchup|condiment|pickle|jam|spread|honey/, 180, "sauces and spreads"],
  [/noodle|pasta|rice|flour|atta|cereal|oat|grain|dal|lentil|pulse|legume/, 180, "dry food"],
  [/can(?:ned)?|tinned/, 365, "canned food"],
  [/beverage|soft.?drink|soda|water|cola/, 180, "drinks"],
  [/spice|masala|tea|coffee|salt|sugar/, 365, "pantry items"],
];

export function suggestShelfLife(text: string) {
  const value = text.toLowerCase();
  for (const [pattern, days, label] of shelfLife)
    if (pattern.test(value)) return { days, label };
  return undefined;
}

export function weightFromQuantity(quantity: string) {
  const match = quantity.toLowerCase().replace(",", ".").match(/(\d+(?:\.\d+)?)\s*(kg|g|gm|grams?|l|ltr|litres?|liters?|ml)\b/);
  if (!match) return undefined;
  const amount = Number(match[1]);
  const kg = /^(kg|l|ltr|lit)/.test(match[2]) ? amount : amount / 1000;
  return kg > 0 && kg < 100 ? Math.round(kg * 1000) / 1000 : undefined;
}

export type ProductInfo = {
  name: string;
  ingredients: string;
  quantityText: string;
  weightKg?: number;
  category: string;
  shelfLife?: { days: number; label: string };
  source: string;
};

type Fetcher = typeof fetch;

async function getJson(url: string, fetcher: Fetcher, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, {
      signal: controller.signal,
      headers: { "User-Agent": "FridgeChef/3.5 (student food inventory app)", Accept: "application/json" },
    });
    if (response.status === 404) return { status: 404, data: {} as any };
    if (!response.ok) throw Error("lookup failed " + response.status);
    return { status: response.status, data: (await response.json()) as any };
  } finally {
    clearTimeout(timer);
  }
}

function joinName(brand: string, name: string) {
  const b = brand.split(",")[0].trim();
  return b && !name.toLowerCase().includes(b.toLowerCase()) ? `${b} ${name}`.trim() : name.trim();
}

export async function lookupProduct(code: string, fetcher: Fetcher = fetch): Promise<ProductInfo | undefined> {
  let networkError: unknown;
  try {
    const { data } = await getJson(
      "https://world.openfoodfacts.org/api/v2/product/" + encodeURIComponent(code) +
        ".json?fields=product_name,product_name_en,generic_name,generic_name_en,abbreviated_product_name,brands,quantity,ingredients_text,ingredients_text_en,categories,categories_tags",
      fetcher,
    );
    const p = data?.product;
    const name = String(p?.product_name_en || p?.product_name || p?.generic_name_en || p?.generic_name || p?.abbreviated_product_name || "").trim();
    if (data?.status === 1 && name) {
      const category = String(p.categories || (p.categories_tags || []).join(" ") || "");
      const quantityText = String(p.quantity || "");
      return {
        name: joinName(String(p.brands || ""), name).slice(0, 80),
        ingredients: String(p.ingredients_text_en || p.ingredients_text || "").slice(0, 500),
        quantityText,
        weightKg: weightFromQuantity(quantityText),
        category,
        shelfLife: suggestShelfLife(category + " " + name),
        source: "Open Food Facts",
      };
    }
  } catch (error) {
    networkError = error;
  }
  try {
    if (/^\d{12,13}$/.test(code)) {
      const { data } = await getJson("https://api.upcitemdb.com/prod/trial/lookup?upc=" + encodeURIComponent(code), fetcher);
      const item = data?.items?.[0];
      if (item?.title) {
        const quantityText = String(item.size || item.weight || "");
        const category = String(item.category || "");
        return {
          name: joinName(String(item.brand || ""), String(item.title)).slice(0, 80),
          ingredients: "",
          quantityText,
          weightKg: weightFromQuantity(quantityText + " " + item.title),
          category,
          shelfLife: suggestShelfLife(category + " " + item.title),
          source: "UPCitemdb",
        };
      }
    }
  } catch (error) {
    networkError = networkError || error;
  }
  if (networkError) throw networkError;
  return undefined;
}
