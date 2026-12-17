const heading = /^(?:ingredients?|allergens?|contains|may contain|nutrition(?:al)?(?: information| facts)?|energy|calories|fat|protein|carbohydrates?|sugar|salt|sodium|storage|keep refrigerated|batch|lot|barcode|net (?:weight|wt)|weight|packed (?:on|at)|manufactured|mfg|mrp|price|test label)\b/i;
const dateHeading = /\b(?:expiry|expiration|expires?|exp\.?|best\s*(?:before|by)|use\s*(?:by|before)|consume\s*(?:by|before)|bbe?|bb\s*date|sell\s*by)\b/i;

function validDate(year: number, month: number, day: number) {
  const value = new Date(Date.UTC(year, month - 1, day));
  return value.getUTCFullYear() === year && value.getUTCMonth() === month - 1 && value.getUTCDate() === day
    ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : "";
}

const monthNames: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const monthWord = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const fullYear = (y: number) => (y < 100 ? 2000 + y : y);
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

// All dates in a line, as YYYY-MM-DD. Day-first (DD/MM/YYYY) is assumed when ambiguous, as on Indian and European labels.
export function labelDates(line: string): string[] {
  const found: string[] = [];
  const text = line.replace(/(\d)[oO]/g, "$10").replace(/[oO](\d)/g, "0$1");
  for (const m of text.matchAll(/\b(20\d{2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})\b/g))
    found.push(validDate(+m[1], +m[2], +m[3]));
  for (const m of text.matchAll(/\b(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4}|\d{2})\b/g)) {
    const a = +m[1], b = +m[2], year = fullYear(+m[3]);
    found.push(b > 12 && a <= 12 ? validDate(year, a, b) : validDate(year, b, a));
  }
  for (const m of text.matchAll(new RegExp("\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s.-]*" + monthWord + "[\\s,.'-]*(20\\d{2}|\\d{2})\\b", "gi")))
    found.push(validDate(fullYear(+m[3]), monthNames[m[2].slice(0, 3).toLowerCase()], +m[1]));
  for (const m of text.matchAll(new RegExp("\\b" + monthWord + "[\\s.-]*(\\d{1,2})(?:st|nd|rd|th)?,?[\\s.-]+(20\\d{2})\\b", "gi")))
    found.push(validDate(+m[3], monthNames[m[1].slice(0, 3).toLowerCase()], +m[2]));
  if (!found.some(Boolean)) {
    // Month-only dates such as "EXP 08/2027" or "BB DEC 2026" mean the end of that month.
    for (const m of text.matchAll(/\b(\d{1,2})\s*[/.-]\s*(20\d{2})\b/g))
      if (+m[1] >= 1 && +m[1] <= 12) found.push(validDate(+m[2], +m[1], lastDay(+m[2], +m[1])));
    for (const m of text.matchAll(new RegExp("\\b" + monthWord + "[\\s.'-]*(20\\d{2}|\\d{2})\\b", "gi"))) {
      const month = monthNames[m[1].slice(0, 3).toLowerCase()], year = fullYear(+m[2]);
      found.push(validDate(year, month, lastDay(year, month)));
    }
  }
  return found.filter(Boolean);
}

function addMonths(date: string, months: number, days = 0) {
  const [y, m, d] = date.split("-").map(Number);
  const value = new Date(Date.UTC(y, m - 1 + months, d + days));
  return value.toISOString().slice(0, 10);
}

function labelDate(line: string) {
  return labelDates(line)[0] || "";
}

// Works out the expiry from a whole label: an explicit expiry/best-before date, or
// "best before N months from manufacture/packing" plus the packed date, or the latest of two dates.
export function labelExpiry(lines: string[]) {
  for (let i = 0; i < lines.length; i++) {
    if (!dateHeading.test(lines[i])) continue;
    const near = labelDates(lines[i] + " " + (lines[i + 1] || ""));
    const relative = (lines[i] + " " + (lines[i + 1] || "")).match(/(\d{1,3})\s*(months?|days?|weeks?|years?)\s*(?:from|after|of)\b/i);
    if (relative) {
      const packed = lines.find((line) => /\b(?:mfg|mfd|manufactured|manufacturing|pkd|packed|packing|production|prod)\b/i.test(line) && labelDates(line).length);
      if (packed) {
        const start = labelDates(packed)[0], n = +relative[1], unit = relative[2].toLowerCase();
        return unit.startsWith("month") ? addMonths(start, n, -1) : unit.startsWith("year") ? addMonths(start, n * 12, -1)
          : addMonths(start, 0, unit.startsWith("week") ? n * 7 : n);
      }
    }
    if (near.length) return near.sort().at(-1)!;
  }
  const all = lines.flatMap((line) => labelDates(line));
  return all.length >= 2 ? all.sort().at(-1)! : "";
}

export function parseFoodLabel(text: string) {
  const lines = text.split(/\r?\n/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  const expires = labelExpiry(lines);

  const ingredientIndex = lines.findIndex(line => /^ingredients?\b\s*[:.-]?/i.test(line));
  let ingredients = "";
  if (ingredientIndex >= 0) {
    ingredients = lines[ingredientIndex].replace(/^ingredients?\b\s*[:.-]?\s*/i, "");
    for (let i = ingredientIndex + 1; i < Math.min(lines.length, ingredientIndex + 4); i++) {
      if (heading.test(lines[i]) || dateHeading.test(lines[i])) break;
      ingredients += (ingredients ? " " : "") + lines[i];
    }
    ingredients = ingredients.slice(0, 500).replace(/[;,. ]+$/, "");
  }

  const name = lines.find(line =>
    line.length >= 3 && line.length <= 90 && /[a-z]{3}/i.test(line) &&
    !heading.test(line) && !dateHeading.test(line) &&
    !/^\d[\d\s.,/%-]*$/.test(line) &&
    !/\b(?:per 100|serving size|recycle|made in|product of|customer service)\b/i.test(line)
  ) || "";
  return { name, ingredients, expires };
}
