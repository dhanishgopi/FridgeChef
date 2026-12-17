import { advancedState, allergyMatches, Location } from "../src/advanced";
import { filterFoods, missingIngredients, isValidDate } from "../src/features";
import { sendTestReminder } from "../src/reminders";
import { c, s } from "../src/homeStyles";
import { router } from "expo-router";
import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  ImageBackground,
  Keyboard,
  Vibration,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useFridge } from "./_layout";
import { Food, recipes, score, daysLeft } from "../src/core";
import { generateRecipe, readLabel, prepareOfflineAI, readReceipt, ReceiptItem } from "../src/ai";
import { lookupProduct, normaliseBarcode, validGtin, weightFromQuantity } from "../src/productLookup";
import { canOfferFreeze } from "../src/smartFood";
import { confirmFreeze } from "../src/freezeAction";
import { dailySummaryEnabled, sendSummaryPreview, setDailySummaryEnabled } from "../src/dailySummary";

type Tab = "Fridge" | "Add" | "Recipes" | "Stats";

// ---------- small helpers ----------
function isoInDays(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function prettyDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
function freshness(food: Food) {
  const left = daysLeft(food.expires);
  if (left < 0) return { label: left === -1 ? "Expired yesterday" : `Expired ${-left}d ago`, color: c.expired, bg: c.expiredBg };
  if (left === 0) return { label: "Use today", color: c.expired, bg: c.expiredBg };
  if (left === 1) return { label: "Tomorrow", color: c.soon, bg: c.soonBg };
  if (left <= 2) return { label: `${left} days`, color: c.soon, bg: c.soonBg };
  return { label: left > 60 ? `${Math.round(left / 30)} months` : `${left} days`, color: c.fresh, bg: c.freshBg };
}
const emojiRules: [RegExp, string][] = [
  [/milk|lassi|buttermilk/, "🥛"], [/egg/, "🥚"], [/cheese|paneer/, "🧀"], [/yog|curd|dahi/, "🥣"],
  [/butter|ghee/, "🧈"], [/bread|bun|pav|toast/, "🍞"], [/tomato/, "🍅"], [/potato/, "🥔"],
  [/carrot/, "🥕"], [/onion|garlic/, "🧅"], [/spinach|lettuce|cabbage|greens|salad|leaf/, "🥬"],
  [/broccoli|cauliflower/, "🥦"], [/cucumber|zucchini/, "🥒"], [/pepper|capsicum|chilli|chili/, "🫑"],
  [/mushroom/, "🍄"], [/corn/, "🌽"], [/banana/, "🍌"], [/apple/, "🍎"], [/orange|lemon|lime/, "🍊"],
  [/grape/, "🍇"], [/mango/, "🥭"], [/berry|berries/, "🍓"], [/chicken|turkey/, "🍗"],
  [/beef|mutton|meat|pork|lamb|sausage/, "🥩"], [/fish|salmon|tuna|prawn|shrimp/, "🐟"],
  [/rice/, "🍚"], [/pasta|noodle|spaghetti|maggi/, "🍝"], [/lentil|dal|bean|chickpea/, "🫘"],
  [/juice/, "🧃"], [/water|soda|cola|drink/, "🥤"], [/chocolate/, "🍫"], [/biscuit|cookie/, "🍪"],
  [/ice.?cream/, "🍨"], [/sauce|ketchup|jam|pickle/, "🫙"], [/tofu/, "🧊"],
];
function foodEmoji(name: string) {
  const n = name.toLowerCase();
  return emojiRules.find(([re]) => re.test(n))?.[1] || "🍽️";
}
function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[s.chip, active && s.chipActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}
// Shows the plain-text recipe format used across the app as a readable card.
function RecipeView({ text }: { text: string }) {
  const lines = text.split("\n");
  const title = lines[0] || "Recipe";
  const sections: Record<string, string[]> = {};
  const intro: string[] = [];
  let current = "";
  for (const line of lines.slice(1)) {
    const heading = line.trim().match(/^(Ingredients|Cooking steps|Missing ingredients)$/i);
    if (heading) {
      current = heading[1].toLowerCase();
      sections[current] = [];
    } else if (line.trim()) (current ? sections[current] : intro).push(line.trim());
  }
  return (
    <View>
      <Text style={s.recipeTitle}>{title}</Text>
      {intro.map((line, i) => (
        <Text key={i} style={s.recipeMeta}>{line}</Text>
      ))}
      {sections["ingredients"] && (
        <>
          <Text style={s.recipeSection}>INGREDIENTS</Text>
          {sections["ingredients"].map((line, i) => (
            <Text key={i} style={s.recipeLine}>{line.startsWith("•") ? line : "• " + line}</Text>
          ))}
        </>
      )}
      {sections["cooking steps"] && (
        <>
          <Text style={s.recipeSection}>STEPS</Text>
          {sections["cooking steps"].map((line, i) => (
            <View key={i} style={{ flexDirection: "row", gap: 10, marginBottom: 8 }}>
              <Text style={s.stepNumber}>{i + 1}</Text>
              <Text style={[s.recipeLine, { flex: 1 }]}>{line.replace(/^\d+[.)]\s*/, "")}</Text>
            </View>
          ))}
        </>
      )}
      {sections["missing ingredients"] && (
        <>
          <Text style={s.recipeSection}>TO BUY</Text>
          <Text style={s.recipeLine}>{sections["missing ingredients"].join(", ")}</Text>
        </>
      )}
      {!sections["ingredients"] && !sections["cooking steps"] && <Text style={s.recipeBody}>{text}</Text>}
    </View>
  );
}

export default function Home() {
  const scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const positions = useRef<Record<string, number>>({});
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [preparing, setPreparing] = useState(false);
  async function prepare() {
    setPreparing(true);
    try {
      await prepareOfflineAI();
      Alert.alert("Ready", "The offline phone AI is set up.");
    } catch (e) {
      Alert.alert("AI setup", String(e));
    } finally {
      setPreparing(false);
    }
  }
  const { foods, used, add, remove, markUsed, saveRecipe, addShopping, features, canUndo, undoLast, updateFood, importFoods, setReminders } = useFridge();
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState("All");
  const [storageFilter, setStorageFilter] = useState("All"),
    [location, setLocation] = useState<Location>("Fridge"),
    [servings, setServings] = useState("1");
  const advanced = advancedState(features.advanced);
  const visibleFoods = filterFoods(foods, search, filter).filter(
    (food) => storageFilter === "All" || (food.location || "Fridge") === storageFilter,
  );
  const [tab, setTab] = useState<Tab>("Fridge");
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [cameraMode, setCameraMode] = useState<"barcode" | "label" | "receipt" | null>(null),
    [torch, setTorch] = useState(false),
    [busy, setBusy] = useState(false),
    [busyText, setBusyText] = useState("Working on it…");
  const [name, setName] = useState(""),
    [barcode, setBarcode] = useState(""),
    [quantity, setQuantity] = useState("1"),
    [expires, setExpires] = useState(""),
    [price, setPrice] = useState(""),
    [weight, setWeight] = useState("");
  const [ingredients, setIngredients] = useState("");
  const [notice, setNotice] = useState<{ title: string; text: string } | null>(null);
  const [request, setRequest] = useState(""),
    [diet, setDiet] = useState(""),
    [aiRecipe, setAiRecipe] = useState("");
  const [summaryOn, setSummaryOn] = useState(true);
  useEffect(() => {
    void dailySummaryEnabled().then(setSummaryOn);
  }, []);
  async function toggleSummary() {
    const next = !summaryOn;
    setSummaryOn(next);
    try {
      await setDailySummaryEnabled(next);
      // Re-plans both the morning summaries and the per-food reminders.
      await setReminders(features.reminders);
    } catch (e) {
      setSummaryOn(!next);
      Alert.alert("Daily summary", String(e));
    }
  }
  const [receiptItems, setReceiptItems] = useState<(ReceiptItem & { include: boolean })[] | null>(null);
  const scanInProgress = useRef(false);
  const lastRead = useRef({ code: "", count: 0, at: 0 });

  const expiredCount = foods.filter((f) => daysLeft(f.expires) < 0).length;
  const soonCount = foods.filter((f) => daysLeft(f.expires) >= 0 && daysLeft(f.expires) <= 2).length;
  const freshCount = foods.length - expiredCount - soonCount;

  function focusField(key: string) {
    setTimeout(
      () => scroll.current?.scrollTo({ y: Math.max(0, (positions.current[key] || 0) - 40), animated: true }),
      350,
    );
  }
  const fieldProps = (key: string) => ({
    onLayout: (event: { nativeEvent: { layout: { y: number } } }) => {
      positions.current[key] = event.nativeEvent.layout.y + (positions.current.form || 0);
    },
    onFocus: () => focusField(key),
    disableFullscreenUI: true,
    placeholderTextColor: "#8a9a8e",
  });

  async function openCamera(mode: "barcode" | "label" | "receipt") {
    if (!permission?.granted) {
      const p = await requestPermission();
      if (!p.granted) {
        Alert.alert("Camera access needed", "Allow camera access in Settings to scan barcodes and labels.");
        return;
      }
    }
    scanInProgress.current = false;
    lastRead.current = { code: "", count: 0, at: 0 };
    setTorch(false);
    setNotice(null);
    if (mode === "receipt") setReceiptItems(null);
    setCameraMode(mode);
  }

  // Accept a retail barcode only when its check digit is valid, or when the same code is read twice.
  function onScanned(data: string, type: string) {
    if (scanInProgress.current) return;
    const code = normaliseBarcode(data, type);
    if (!code) return;
    const now = Date.now();
    const same = lastRead.current.code === code && now - lastRead.current.at < 2500;
    lastRead.current = { code, count: same ? lastRead.current.count + 1 : 1, at: now };
    if (!validGtin(code) && lastRead.current.count < 2) return;
    Vibration.vibrate(60);
    void lookup(code);
  }

  async function lookup(code: string) {
    if (scanInProgress.current) return;
    scanInProgress.current = true;
    setCameraMode(null);
    setTorch(false);
    setBarcode(code);
    setBusyText("Looking up product…");
    setBusy(true);
    try {
      const saved =
        advanced.barcodes.find((product) => product.barcode === code) || foods.find((food) => food.barcode === code);
      if (saved) {
        setName(saved.name);
        setIngredients(saved.ingredients || "");
        setNotice({ title: "✓ Found in your barcode memory", text: `${saved.name}. Set the expiry date from the pack, then save.` });
        return;
      }
      const product = await lookupProduct(code);
      if (!product) {
        setName("");
        setIngredients("");
        setNotice({
          title: "Barcode read, product not in the databases",
          text: `Code ${code}. Tap “Read label” to fill the name and date from the package, or type them. FridgeChef will remember this product next time.`,
        });
        return;
      }
      setName(product.name);
      setIngredients(product.ingredients);
      if (product.weightKg && !weight) setWeight(String(product.weightKg));
      let estimate = "";
      if (product.shelfLife && !expires) {
        setExpires(isoInDays(product.shelfLife.days));
        estimate = ` Expiry pre-filled as a typical ${product.shelfLife.days}-day estimate for ${product.shelfLife.label} — change it to the date printed on the pack.`;
      }
      setNotice({
        title: `✓ ${product.name}`,
        text: `Found in ${product.source}${product.quantityText ? " · " + product.quantityText : ""}.${estimate}`,
      });
    } catch {
      setNotice({
        title: "Barcode read — lookup unavailable",
        text: `Code ${code}. Check your internet connection, or tap “Read label” to fill the details from the package.`,
      });
    } finally {
      setBusy(false);
    }
  }

  async function label() {
    if (busy) return;
    setBusyText("Reading the label…");
    setBusy(true);
    try {
      const photo = await camera.current?.takePictureAsync({ base64: true, quality: 0.45 });
      if (!photo?.uri) throw Error("No image captured");
      setCameraMode(null);
      setTorch(false);
      const result = await readLabel(photo.uri, photo.base64);
      if (result.name) setName(result.name);
      if (result.ingredients) setIngredients(result.ingredients);
      if (result.expires) setExpires(result.expires);
      const kg = result.quantityText ? weightFromQuantity(result.quantityText) : undefined;
      if (kg && !weight) setWeight(String(kg));
      const found = [
        result.name && "name",
        result.expires && "expiry date",
        result.ingredients && "ingredients",
        kg && "weight",
      ].filter(Boolean);
      setNotice({
        title: found.length ? `✓ Read ${found.join(", ")}` : "Couldn't read much from that photo",
        text:
          (result.expires ? "" : "No expiry date found — pick one below. ") +
          (result.allergens ? `Allergens on label: ${result.allergens}. ` : "") +
          `${result.source}. Check every field against the package before saving.`,
      });
    } catch (e) {
      setCameraMode(null);
      Alert.alert("Label scan", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function receipt() {
    if (busy) return;
    setBusyText("Reading the receipt with Gemini…");
    setBusy(true);
    try {
      const photo = await camera.current?.takePictureAsync({ base64: true, quality: 0.5 });
      if (!photo?.base64) throw Error("No image captured");
      setCameraMode(null);
      setTorch(false);
      const items = await readReceipt(photo.base64);
      setReceiptItems(items.map((item) => ({ ...item, include: true })));
    } catch (e) {
      setCameraMode(null);
      Alert.alert("Receipt scan", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function addReceiptItems() {
    const chosen = (receiptItems || []).filter((item) => item.include);
    if (!chosen.length) {
      Alert.alert("Nothing selected", "Tick at least one item to add.");
      return;
    }
    const stamp = Date.now();
    try {
      await importFoods(
        chosen.map((item, index) => ({
          id: `${stamp}-r${index}`,
          name: item.name,
          quantity: item.quantity,
          expires: isoInDays(item.days),
          added: stamp,
          location: item.location,
          estimatedPrice: item.price,
          weightKg: weightFromQuantity(item.quantity) || 0,
        })),
      );
      setReceiptItems(null);
      setTab("Fridge");
      Alert.alert(
        "Added from receipt 🧾",
        `${chosen.length} item${chosen.length === 1 ? "" : "s"} added. Expiry dates are typical estimates — tap an item to correct its date from the pack.`,
      );
    } catch (e) {
      Alert.alert("Could not add items", e instanceof Error ? e.message : String(e));
    }
  }

  async function save() {
    if (!name.trim()) {
      Alert.alert("Add a name", "Enter the food name, or scan the barcode or label.");
      return;
    }
    if (!isValidDate(expires)) {
      Alert.alert("Pick an expiry date", "Tap one of the date buttons or type the date as YYYY-MM-DD.");
      return;
    }
    const p = Number(price || 0),
      w = Number(weight || 0);
    if (!Number.isFinite(p) || p < 0 || !Number.isFinite(w) || w < 0) {
      Alert.alert("Check amounts", "Price and weight must be positive numbers.");
      return;
    }
    const f: Food = {
      id: String(Date.now()),
      name: name.trim(),
      barcode: barcode || undefined,
      quantity: quantity || "1",
      expires,
      added: Date.now(),
      ingredients,
      location,
      estimatedPrice: p,
      weightKg: w,
    };
    try {
      await add(f);
    } catch (e) {
      Alert.alert("Could not save food", String(e));
      return;
    }
    setIngredients("");
    setName("");
    setBarcode("");
    setQuantity("1");
    setExpires("");
    setPrice("");
    setWeight("");
    setNotice(null);
    setStorageFilter("All");
    setSearch("");
    setFilter("All");
    setTab("Fridge");
  }

  async function ai(rescue = false) {
    setBusyText(rescue ? "Rescuing food that expires soon…" : "Creating your recipe…");
    setBusy(true);
    try {
      const selected = rescue
        ? foods.filter((food) => daysLeft(food.expires) >= 0 && daysLeft(food.expires) <= 2)
        : foods;
      if (rescue && !selected.length) throw Error("Nothing expires in the next two days. Nice work!");
      setAiRecipe(
        await generateRecipe(
          selected,
          diet,
          rescue ? "Use these soon-expiring foods. " + request : request,
          Math.min(12, Math.max(1, Number(servings) || 1)),
          advanced.allergies,
        ),
      );
    } catch (e) {
      Alert.alert("Recipe assistant", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const month = used.filter((f) => {
    const d = new Date(f.usedAt),
      n = new Date();
    return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear();
  });
  const quantityNumber = /^\d+$/.test(quantity.trim()) ? Number(quantity) : undefined;
  const expiryLeft = isValidDate(expires) ? daysLeft(expires) : undefined;
  const dateOptions: [string, number][] = [
    ["Today", 0], ["Tomorrow", 1], ["3 days", 3], ["1 week", 7], ["2 weeks", 14], ["1 month", 30], ["3 months", 90],
  ];
  const today = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : landscape ? "height" : undefined}
      style={[
        s.root,
        { paddingTop: insets.top + (landscape ? 4 : 12), paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right },
      ]}
    >
      <ImageBackground source={require("../assets/kitchen.png")} style={StyleSheet.absoluteFill} resizeMode="cover" />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(10,18,13,0.86)" }]} />

      <View style={[s.header, landscape && { paddingBottom: 4 }]}>
        <View>
          <Text style={s.brand}>
            Fridge<Text style={s.brandAccent}>Chef</Text>
          </Text>
          {!landscape && <Text style={s.tagline}>{today}</Text>}
        </View>
        <View style={s.headerButtons}>
          <TouchableOpacity
            style={s.iconButton}
            onPress={() => router.push("/account")}
            accessibilityRole="button"
            accessibilityLabel="Account"
          >
            <Text style={s.iconButtonText}>👤</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={s.chatLaunch}
            onPress={() => router.push("/chat")}
            accessibilityRole="button"
            accessibilityLabel="Open FridgeChef AI chat"
          >
            <Text style={s.chatLaunchIcon}>💬</Text>
            <Text style={s.chatLaunchText}>Chat AI</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        ref={scroll}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          s.content,
          {
            paddingBottom: keyboardOpen ? (landscape ? 150 : 340) : 32,
            maxWidth: landscape ? 1000 : undefined,
            width: "100%",
            alignSelf: "center",
          },
        ]}
      >
        {busy && (
          <View style={[s.notice, { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 0, marginBottom: 12 }]}>
            <ActivityIndicator color="#1d3b5c" />
            <Text style={s.noticeText}>{busyText}</Text>
          </View>
        )}

        {tab === "Fridge" && (
          <>
            <View style={s.tiles}>
              {[
                { label: "Fresh", value: freshCount, color: c.accent, filter: "Fresh" },
                { label: "Use soon", value: soonCount, color: "#ffc15e", filter: "Use soon" },
                { label: "Expired", value: expiredCount, color: "#ff8a7a", filter: "Expired" },
              ].map((t) => (
                <TouchableOpacity
                  key={t.label}
                  style={[s.tile, filter === t.filter && s.tileActive]}
                  onPress={() => setFilter(filter === t.filter ? "All" : t.filter)}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.value} ${t.label}. Tap to filter.`}
                >
                  <Text style={[s.tileNumber, { color: t.color }]}>{t.value}</Text>
                  <Text style={s.tileLabel}>{t.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={s.searchBox}>
              <Text style={{ fontSize: 16 }}>🔍</Text>
              <TextInput
                disableFullscreenUI
                style={s.searchInput}
                placeholderTextColor="#8a9a8e"
                placeholder={`Search ${foods.length} foods`}
                value={search}
                onChangeText={setSearch}
              />
              {search !== "" && (
                <TouchableOpacity onPress={() => setSearch("")} accessibilityLabel="Clear search">
                  <Text style={{ fontSize: 16, color: c.inkSoft }}>✕</Text>
                </TouchableOpacity>
              )}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
              {["All", "Fridge", "Freezer", "Pantry"].map((value) => (
                <Chip
                  key={value}
                  label={{ All: "All places", Fridge: "🧊 Fridge", Freezer: "❄️ Freezer", Pantry: "🥫 Pantry" }[value]!}
                  active={storageFilter === value}
                  onPress={() => setStorageFilter(value)}
                />
              ))}
              {filter !== "All" && <Chip label={`${filter} ✕`} active onPress={() => setFilter("All")} />}
            </ScrollView>

            {canUndo && (
              <TouchableOpacity
                style={s.buttonSecondary}
                onPress={() => undoLast().catch((e) => Alert.alert("Undo", String(e)))}
              >
                <Text style={s.buttonSecondaryText}>↩ Undo last change</Text>
              </TouchableOpacity>
            )}

            {foods.length === 0 ? (
              <View style={s.card}>
                <Text style={s.cardTitle}>Your fridge is empty</Text>
                <Text style={s.cardText}>Scan a barcode or add your first food to start tracking expiry dates.</Text>
                <TouchableOpacity style={s.button} onPress={() => setTab("Add")}>
                  <Text style={s.buttonText}>＋ Add food</Text>
                </TouchableOpacity>
              </View>
            ) : visibleFoods.length === 0 ? (
              <Text style={s.note}>No food matches this search and filter.</Text>
            ) : (
              <View style={landscape ? { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" } : undefined}>
                {visibleFoods.map((f) => {
                  const fresh = freshness(f);
                  const allergy = allergyMatches(f.name + " " + (f.ingredients || ""), advanced.allergies);
                  return (
                    <TouchableOpacity
                      key={f.id}
                      activeOpacity={0.85}
                      onPress={() => router.push({ pathname: "/food", params: { id: f.id } })}
                      style={[s.foodRow, landscape && { width: "49%" }]}
                      accessibilityLabel={`${f.name}, ${fresh.label}. Tap to edit.`}
                    >
                      <View style={[s.foodBar, { backgroundColor: fresh.color }]} />
                      <View style={s.foodEmoji}>
                        <Text style={s.foodEmojiText}>{foodEmoji(f.name)}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[s.foodName, { marginRight: 100 }]} numberOfLines={1}>{f.name}</Text>
                        <Text style={s.foodMeta} numberOfLines={1}>
                          {f.quantity} · {f.location || "Fridge"} · {prettyDate(f.expires)}
                          {f.openedOn ? " · opened" : ""}
                        </Text>
                        {allergy.length > 0 && <Text style={s.foodWarn}>⚠ Allergy check: {allergy.join(", ")}</Text>}
                        <View style={s.rowActions}>
                          {canOfferFreeze(f) && (
                            <TouchableOpacity
                              style={[s.smallButton, { backgroundColor: "#e3eefb" }]}
                              onPress={() => confirmFreeze(f, updateFood)}
                            >
                              <Text style={[s.smallButtonText, { color: "#24476b" }]}>❄️ Freeze</Text>
                            </TouchableOpacity>
                          )}
                          <TouchableOpacity
                            style={s.smallButton}
                            onPress={() =>
                              Alert.alert("Used it all?", `${f.name} · ${f.quantity}. To use only part, tap the item to edit it.`, [
                                { text: "Cancel", style: "cancel" },
                                {
                                  text: "Used all",
                                  onPress: () =>
                                    void markUsed(f.id).catch((e) => Alert.alert("Could not record usage", String(e))),
                                },
                              ])
                            }
                          >
                            <Text style={s.smallButtonText}>✓ Used</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[s.smallButton, { backgroundColor: "#fbeeee" }]}
                            onPress={() =>
                              Alert.alert(
                                "Remove this item?",
                                "This deletes it without recording use or waste. To record wasted food, tap the item and choose waste. You can undo this.",
                                [
                                  { text: "Cancel", style: "cancel" },
                                  {
                                    text: "Remove",
                                    style: "destructive",
                                    onPress: () =>
                                      void remove(f.id).catch((e) => Alert.alert("Could not remove food", String(e))),
                                  },
                                ],
                              )
                            }
                          >
                            <Text style={[s.smallButtonText, { color: c.expired }]}>Remove</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                      <View style={[s.pill, { backgroundColor: fresh.bg, position: "absolute", top: 12, right: 12 }]}>
                        <Text style={[s.pillText, { color: fresh.color }]}>{fresh.label}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <Text style={s.section}>MORE</Text>
            <View style={s.menuGrid}>
              {[
                { icon: "🛒", title: "Shopping & tools", text: "Shopping list, saved recipes, backup, reminders", go: "/tools" },
                { icon: "🗓️", title: "Planner & profile", text: "Meal plan, allergies, barcode memory", go: "/advanced" },
              ].map((m) => (
                <TouchableOpacity key={m.title} style={s.menuItem} onPress={() => router.push(m.go as any)}>
                  <Text style={s.menuIcon}>{m.icon}</Text>
                  <Text style={s.menuTitle}>{m.title}</Text>
                  <Text style={s.menuText}>{m.text}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}

        {tab === "Add" && (
          <>
            <Text style={s.heading}>Add food</Text>
            <Text style={s.subheading}>Scan to fill details automatically, or type them in.</Text>
            <View style={s.segment}>
              {(["Fridge", "Freezer", "Pantry"] as Location[]).map((value) => (
                <TouchableOpacity
                  key={value}
                  onPress={() => setLocation(value)}
                  style={[s.segmentItem, location === value && s.segmentActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: location === value }}
                >
                  <Text style={[s.segmentText, location === value && s.segmentTextActive]}>
                    {{ Fridge: "🧊 Fridge", Freezer: "❄️ Freezer", Pantry: "🥫 Pantry" }[value]}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {!cameraMode && (
              <View style={s.scanRow}>
                <TouchableOpacity style={s.scanCard} onPress={() => openCamera("barcode")} disabled={busy}>
                  <Text style={s.scanIcon}>▮▯▮▮</Text>
                  <View>
                    <Text style={s.scanTitle}>Scan barcode</Text>
                    <Text style={s.scanText}>Name, ingredients & weight</Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity style={[s.scanCard, s.scanCardAlt]} onPress={() => openCamera("label")} disabled={busy}>
                  <Text style={s.scanIcon}>📷</Text>
                  <View>
                    <Text style={s.scanTitle}>Read label</Text>
                    <Text style={s.scanText}>Expiry date & ingredients</Text>
                  </View>
                </TouchableOpacity>
              </View>
            )}
            {!cameraMode && (
              <TouchableOpacity
                style={[s.scanCard, { backgroundColor: "#7a4f1d", minHeight: 0, marginTop: 10, flexDirection: "row", alignItems: "center", gap: 14 }]}
                onPress={() => openCamera("receipt")}
                disabled={busy}
              >
                <Text style={s.scanIcon}>🧾</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[s.scanTitle, { marginTop: 0 }]}>Scan a shopping receipt</Text>
                  <Text style={[s.scanText, { color: "#f6e3c9" }]}>Add everything you bought at once · needs internet</Text>
                </View>
              </TouchableOpacity>
            )}

            {cameraMode && (
              <View style={[s.camera, landscape && { height: Math.min(260, height * 0.5) }]}>
                <CameraView
                  ref={camera}
                  style={{ flex: 1 }}
                  facing="back"
                  enableTorch={torch}
                  autofocus="on"
                  barcodeScannerSettings={
                    cameraMode === "barcode" ? { barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e", "code128"] } : undefined
                  }
                  onBarcodeScanned={cameraMode === "barcode" ? ({ data, type }) => onScanned(data, type) : undefined}
                />
                <View pointerEvents="none" style={s.cameraOverlay}>
                  <View
                    style={[
                      s.scanFrame,
                      cameraMode === "barcode"
                        ? { width: "78%", height: 150 }
                        : cameraMode === "receipt"
                          ? { width: "70%", height: "78%" }
                          : { width: "86%", height: "62%" },
                    ]}
                  />
                </View>
                <Text style={s.cameraHint}>
                  {cameraMode === "barcode"
                    ? "Fit the barcode inside the frame"
                    : cameraMode === "receipt"
                      ? "Lay the receipt flat, fill the frame, then tap"
                      : "Fill the frame with the label, then tap"}
                </Text>
                <View style={s.cameraBar}>
                  <TouchableOpacity style={s.cameraPill} onPress={() => setCameraMode(null)}>
                    <Text style={s.cameraPillText}>Cancel</Text>
                  </TouchableOpacity>
                  {cameraMode !== "barcode" && (
                    <TouchableOpacity
                      style={s.shutter}
                      onPress={cameraMode === "receipt" ? receipt : label}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel="Take label photo"
                    />
                  )}
                  <TouchableOpacity style={s.cameraPill} onPress={() => setTorch(!torch)}>
                    <Text style={s.cameraPillText}>{torch ? "🔦 On" : "🔦 Off"}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {receiptItems && (
              <View style={[s.card, { marginTop: 14 }]}>
                <Text style={s.cardTitle}>🧾 {receiptItems.length} food items found</Text>
                <Text style={s.cardText}>Untick anything you don't want. Dates are typical estimates — check the packs.</Text>
                {receiptItems.map((item, index) => (
                  <TouchableOpacity
                    key={index}
                    onPress={() =>
                      setReceiptItems(receiptItems.map((r, i) => (i === index ? { ...r, include: !r.include } : r)))
                    }
                    style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderColor: "#eef1ec", opacity: item.include ? 1 : 0.45 }}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: item.include }}
                  >
                    <Text style={{ fontSize: 22 }}>{item.include ? "☑️" : "⬜"}</Text>
                    <Text style={{ fontSize: 22 }}>{foodEmoji(item.name)}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={s.foodName} numberOfLines={1}>{item.name}</Text>
                      <Text style={s.foodMeta}>
                        {item.quantity} · {item.location} · until {prettyDate(isoInDays(item.days))}
                        {item.price ? ` · ${item.price}` : ""}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
                <View style={[s.inlineRow, { marginTop: 14 }]}>
                  <TouchableOpacity style={[s.buttonSecondary, { flex: 1, backgroundColor: "#eef1ec", borderColor: "#eef1ec" }]} onPress={() => setReceiptItems(null)}>
                    <Text style={[s.buttonSecondaryText, { color: c.ink }]}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.button, { flex: 2 }]} onPress={addReceiptItems}>
                    <Text style={s.buttonText}>Add {receiptItems.filter((r) => r.include).length} items</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
            {notice && (
              <View style={s.notice}>
                <Text style={s.noticeTitle}>{notice.title}</Text>
                <Text style={s.noticeText}>{notice.text}</Text>
              </View>
            )}

            <View
              style={s.formCard}
              onLayout={(event) => {
                positions.current.form = event.nativeEvent.layout.y;
              }}
            >
              <Text style={[s.fieldLabel, { marginTop: 0 }]}>Food name</Text>
              <TextInput {...fieldProps("name")} style={s.input} placeholder="e.g. Tomatoes" value={name} onChangeText={setName} />

              <Text style={s.fieldLabel}>Expiry date</Text>
              <Text style={s.fieldHint}>
                {expiryLeft === undefined
                  ? "Tap a button or type YYYY-MM-DD"
                  : `${prettyDate(expires)} · ${expiryLeft < 0 ? "already expired" : expiryLeft === 0 ? "today" : `in ${expiryLeft} day${expiryLeft === 1 ? "" : "s"}`}`}
              </Text>
              <View style={s.dateChips}>
                {dateOptions.map(([labelText, days]) => {
                  const active = expires === isoInDays(days);
                  return (
                    <TouchableOpacity
                      key={labelText}
                      style={[s.dateChip, active && s.dateChipActive]}
                      onPress={() => setExpires(isoInDays(days))}
                    >
                      <Text style={[s.dateChipText, active && s.dateChipTextActive]}>{labelText}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <TextInput
                {...fieldProps("expires")}
                style={s.input}
                placeholder="or type e.g. 2026-12-24"
                value={expires}
                keyboardType="number-pad"
                maxLength={10}
                onChangeText={(value) => {
                  const digits = value.replace(/\D/g, "").slice(0, 8);
                  setExpires([digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)].filter(Boolean).join("-"));
                }}
              />

              <Text style={s.fieldLabel}>Quantity</Text>
              <View style={s.stepper}>
                <TouchableOpacity
                  style={s.stepButton}
                  onPress={() => quantityNumber !== undefined && setQuantity(String(Math.max(1, quantityNumber - 1)))}
                  accessibilityLabel="Decrease quantity"
                >
                  <Text style={s.stepButtonText}>−</Text>
                </TouchableOpacity>
                <TextInput
                  {...fieldProps("quantity")}
                  style={[s.input, { flex: 1, marginTop: 0, textAlign: "center" }]}
                  placeholder="1, 2 packs, 500 g…"
                  value={quantity}
                  onChangeText={setQuantity}
                />
                <TouchableOpacity
                  style={s.stepButton}
                  onPress={() => setQuantity(String((quantityNumber ?? 0) + 1))}
                  accessibilityLabel="Increase quantity"
                >
                  <Text style={s.stepButtonText}>＋</Text>
                </TouchableOpacity>
              </View>

              <View style={s.inlineRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.fieldLabel}>Price · optional</Text>
                  <TextInput {...fieldProps("price")} style={s.input} placeholder="e.g. 40" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.fieldLabel}>Weight kg · optional</Text>
                  <TextInput {...fieldProps("weight")} style={s.input} placeholder="e.g. 0.5" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" />
                </View>
              </View>

              <Text style={s.fieldLabel}>Ingredients · optional</Text>
              <TextInput
                {...fieldProps("ingredients")}
                style={[s.input, { minHeight: 70, textAlignVertical: "top" }]}
                multiline
                placeholder="Filled automatically when scanning"
                value={ingredients}
                onChangeText={setIngredients}
              />
              {barcode !== "" && (
                <Text selectable style={[s.fieldHint, { marginTop: 10 }]}>
                  Barcode {barcode} · remembered for next time
                </Text>
              )}
              <TouchableOpacity style={[s.button, { marginTop: 16 }]} onPress={save} disabled={busy}>
                <Text style={s.buttonText}>Save to {location.toLowerCase()}</Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        {tab === "Recipes" && (
          <>
            <Text style={s.heading}>What's cooking?</Text>
            <Text style={s.subheading}>Recipes made from what you have, using food that expires first.</Text>
            <View style={s.formCard}>
              <Text style={[s.fieldLabel, { marginTop: 0 }]}>I'd like to cook… · optional</Text>
              <TextInput
                {...fieldProps("request")}
                style={s.input}
                placeholder="e.g. a quick tomato dinner"
                value={request}
                onChangeText={setRequest}
                returnKeyType="search"
                onSubmitEditing={() => !busy && void ai(false)}
              />
              <View style={s.inlineRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.fieldLabel}>Servings</Text>
                  <View style={s.stepper}>
                    <TouchableOpacity
                      style={s.stepButton}
                      onPress={() => setServings(String(Math.max(1, (Number(servings) || 1) - 1)))}
                      accessibilityLabel="Fewer servings"
                    >
                      <Text style={s.stepButtonText}>−</Text>
                    </TouchableOpacity>
                    <Text style={[s.recipeTitle, { minWidth: 30, textAlign: "center" }]}>{servings}</Text>
                    <TouchableOpacity
                      style={s.stepButton}
                      onPress={() => setServings(String(Math.min(12, (Number(servings) || 1) + 1)))}
                      accessibilityLabel="More servings"
                    >
                      <Text style={s.stepButtonText}>＋</Text>
                    </TouchableOpacity>
                  </View>
                </View>
                <View style={{ flex: 1.3 }}>
                  <Text style={s.fieldLabel}>Diet · optional</Text>
                  <TextInput
                    {...fieldProps("diet")}
                    style={s.input}
                    placeholder="e.g. vegetarian, non veg"
                    value={diet}
                    onChangeText={setDiet}
                    returnKeyType="search"
                    onSubmitEditing={() => !busy && void ai(false)}
                  />
                </View>
              </View>
              <TouchableOpacity style={[s.button, { marginTop: 16 }]} onPress={() => ai(false)} disabled={busy || preparing}>
                <Text style={s.buttonText}>{busy ? "Creating your recipe…" : "🍳 Create my recipe"}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.button, { backgroundColor: soonCount ? "#b26a00" : "#7d8a80" }]}
                onPress={() => ai(true)}
                disabled={busy || preparing}
              >
                <Text style={s.buttonText}>🛟 Rescue {soonCount} item{soonCount === 1 ? "" : "s"} expiring soon</Text>
              </TouchableOpacity>
              {advanced.allergies.length > 0 && (
                <Text style={s.fieldHint}>Avoiding your allergy keywords: {advanced.allergies.join(", ")}</Text>
              )}
            </View>

            {aiRecipe !== "" && (
              <View style={[s.card, { marginTop: 14 }]}>
                {allergyMatches(aiRecipe, advanced.allergies).length > 0 && (
                  <Text style={[s.foodWarn, { marginBottom: 8 }]}>
                    ⚠ Check allergy keywords: {allergyMatches(aiRecipe, advanced.allergies).join(", ")}
                  </Text>
                )}
                <RecipeView text={aiRecipe} />
                <View style={[s.inlineRow, { marginTop: 14 }]}>
                  <TouchableOpacity
                    style={[s.button, { flex: 1 }]}
                    onPress={async () => {
                      try {
                        await saveRecipe(aiRecipe);
                        Alert.alert("Saved", "Recipe saved in Shopping & tools.");
                      } catch (e) {
                        Alert.alert("Could not save", String(e));
                      }
                    }}
                  >
                    <Text style={s.buttonText}>Save</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[s.button, { flex: 1.6, backgroundColor: "#3d5f8f" }]}
                    onPress={async () => {
                      try {
                        await addShopping(missingIngredients(aiRecipe));
                        Alert.alert("Shopping list", "Missing ingredients added.");
                      } catch (e) {
                        Alert.alert("Shopping list", String(e));
                      }
                    }}
                  >
                    <Text style={s.buttonText}>🛒 Add missing to list</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <Text style={s.section}>QUICK IDEAS FROM YOUR FRIDGE</Text>
            {[...recipes]
              .sort((a, b) => score(b, foods) - score(a, foods))
              .map((r) => {
                const have = r.ingredients.filter((i) => foods.some((f) => f.name.toLowerCase().includes(i))).length;
                return (
                  <TouchableOpacity
                    key={r.name}
                    style={s.idea}
                    onPress={() => {
                      setRequest(r.name);
                      scroll.current?.scrollTo({ y: 0, animated: true });
                    }}
                    accessibilityLabel={`${r.name}. Tap to use as your recipe request.`}
                  >
                    <Text style={{ fontSize: 30 }}>{foodEmoji(r.name + " " + r.ingredients.join(" "))}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={s.ideaTitle}>{r.name}</Text>
                      <Text style={s.ideaText} numberOfLines={2}>{r.ingredients.join(", ")}</Text>
                    </View>
                    <View style={[s.pill, { backgroundColor: have === r.ingredients.length ? c.freshBg : have ? c.soonBg : "#eef1ec" }]}>
                      <Text style={[s.pillText, { color: have === r.ingredients.length ? c.fresh : have ? c.soon : c.inkSoft }]}>
                        {have}/{r.ingredients.length}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            <TouchableOpacity style={s.buttonSecondary} onPress={() => router.push("/chat")}>
              <Text style={s.buttonSecondaryText}>💬 Ask the chat for more ideas</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={prepare} disabled={preparing || busy} style={{ alignSelf: "center", padding: 10 }}>
              <Text style={s.note}>{preparing ? "Preparing offline AI…" : "Set up offline phone AI"}</Text>
            </TouchableOpacity>
          </>
        )}

        {tab === "Stats" && (
          <>
            <Text style={s.heading}>Your overview</Text>
            <Text style={s.subheading}>How your food is doing right now.</Text>
            <View style={s.card}>
              <Text style={s.cardTitle}>{foods.length} foods tracked</Text>
              <View style={s.meter}>
                {foods.length > 0 && (
                  <>
                    <View style={{ flex: freshCount, backgroundColor: c.fresh }} />
                    <View style={{ flex: soonCount, backgroundColor: "#f0a500" }} />
                    <View style={{ flex: expiredCount, backgroundColor: c.expired }} />
                  </>
                )}
              </View>
              <View style={s.legend}>
                <Text style={[s.legendText, { color: c.fresh }]}>● {freshCount} fresh</Text>
                <Text style={[s.legendText, { color: c.soon }]}>● {soonCount} use soon</Text>
                <Text style={[s.legendText, { color: c.expired }]}>● {expiredCount} expired</Text>
              </View>
            </View>
            <View style={s.tiles}>
              <View style={s.tile}>
                <Text style={s.tileNumber}>{month.length}</Text>
                <Text style={s.tileLabel}>Used this month</Text>
              </View>
              <View style={s.tile}>
                <Text style={s.tileNumber}>{month.reduce((n, f) => n + f.estimatedPrice, 0).toFixed(0)}</Text>
                <Text style={s.tileLabel}>Value used</Text>
              </View>
              <View style={s.tile}>
                <Text style={s.tileNumber}>{month.reduce((n, f) => n + f.weightKg, 0).toFixed(1)}</Text>
                <Text style={s.tileLabel}>kg used</Text>
              </View>
            </View>
            <Text style={s.note}>Totals use your own estimates for items marked used.</Text>

            <Text style={s.section}>MANAGE</Text>
            <View style={s.menuGrid}>
              {[
                { icon: "🛒", title: "Shopping & tools", text: "Lists, favourites, backups, waste", go: "/tools" },
                { icon: "🗓️", title: "Planner & profile", text: "Meal plan, allergies, barcodes", go: "/advanced" },
                { icon: "🧪", title: "AI checks", text: "Test the on-device AI", go: "/diagnostics" },
              ].map((m) => (
                <TouchableOpacity key={m.title} style={s.menuItem} onPress={() => router.push(m.go as any)}>
                  <Text style={s.menuIcon}>{m.icon}</Text>
                  <Text style={s.menuTitle}>{m.title}</Text>
                  <Text style={s.menuText}>{m.text}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={s.menuItem}
                onPress={() => router.push({ pathname: "/tools", params: { page: "Backup" } })}
              >
                <Text style={s.menuIcon}>📧</Text>
                <Text style={s.menuTitle}>Email my data</Text>
                <Text style={s.menuText}>Send your food list or a backup with Gmail</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.menuItem, summaryOn && { borderColor: c.accent }]} onPress={toggleSummary}>
                <Text style={s.menuIcon}>🌅</Text>
                <Text style={s.menuTitle}>Daily summary: {summaryOn ? "On" : "Off"}</Text>
                <Text style={s.menuText}>
                  {summaryOn
                    ? `One message at ${String(features.reminders.hour).padStart(2, "0")}:${String(features.reminders.minute).padStart(2, "0")} on days food needs using`
                    : "Tap to get one smart morning message instead of one alert per food"}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={s.menuItem}
                onPress={async () => {
                  try {
                    await sendSummaryPreview(foods);
                    Alert.alert("Preview on its way", "Today's summary will appear in about 5 seconds.");
                  } catch (e) {
                    Alert.alert("Daily summary", e instanceof Error ? e.message : String(e));
                  }
                }}
              >
                <Text style={s.menuIcon}>👀</Text>
                <Text style={s.menuTitle}>Preview summary</Text>
                <Text style={s.menuText}>See today's message now</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={s.menuItem}
                onPress={async () => {
                  try {
                    await sendTestReminder();
                    Alert.alert("Test scheduled", "A notification should arrive in about 10 seconds.");
                  } catch (e) {
                    Alert.alert("Notification test", String(e));
                  }
                }}
              >
                <Text style={s.menuIcon}>🔔</Text>
                <Text style={s.menuTitle}>Test reminder</Text>
                <Text style={s.menuText}>Send a notification in 10 s</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>

      {!keyboardOpen && (
        <View style={[s.tabs, landscape && { paddingVertical: 3 }]}>
          {(["Fridge", "Add", "Recipes", "Stats"] as Tab[]).map((t) => (
            <TouchableOpacity
              key={t}
              onPress={() => {
                setTab(t);
                setCameraMode(null);
                setTorch(false);
                scroll.current?.scrollTo({ y: 0, animated: false });
              }}
              style={[s.tab, landscape && { flexDirection: "row", justifyContent: "center", gap: 8 }, tab === t && s.active]}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
            >
              <Text style={[s.tabIcon, tab === t && s.tabIconActive]}>
                {{ Fridge: "🧊", Add: "➕", Recipes: "🍳", Stats: "📊" }[t]}
              </Text>
              <Text style={[s.tabText, tab === t && s.tabTextActive]}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}
