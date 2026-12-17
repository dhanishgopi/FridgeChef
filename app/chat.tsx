import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  ActivityIndicator,
  Keyboard,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useFridge } from "./_layout";
import { advancedState, recipeServings, scaleRecipe } from "../src/advanced";
import { missingIngredients } from "../src/features";
import { answerFridgeChat, generateRecipe, stopFridgeChat } from "../src/ai";
import {
  ChatMessage,
  CHAT_LIMIT,
  chatIntent,
  chatServings,
  quickChatReply,
  chatFailureReply,
} from "../src/chatLogic";
import { loadChat, saveChat, clearChat } from "../src/chatStorage";
import { loadOnlineAISetting, onlineAIConfigured, setOnlineAIEnabled } from "../src/gemini";

// Survives route unmounts so reopening chat cannot overwrite an in-flight reply.
let conversationBusy = false;
export default function Chat() {
  const store = useFridge(),
    insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [messages, setMessages] = useState<ChatMessage[]>([]),
    [input, setInput] = useState(""),
    [diet, setDiet] = useState("");
  const [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [elapsed, setElapsed] = useState(0),
    [stopping, setStopping] = useState(false);
  const [onlineAI, setOnlineAI] = useState(true);
  const compact = keyboardOpen && composerFocused;
  useEffect(() => {
    void loadOnlineAISetting().then((value) => mounted.current && setOnlineAI(value));
  }, []);
  async function toggleOnlineAI() {
    const next = !onlineAI;
    setOnlineAI(next);
    try {
      await setOnlineAIEnabled(next);
    } catch (e) {
      setOnlineAI(!next);
      setError(String(e));
    }
  }
  const mounted = useRef(true),
    locked = useRef(false),
    scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const allergies = advancedState(store.features.advanced).allergies;
  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    setElapsed(0);
    const timer = setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [busy]);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () =>
      setKeyboardOpen(true),
    );
    const hide = Keyboard.addListener("keyboardDidHide", () =>
      setKeyboardOpen(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, []);
  async function load() {
    setLoading(true);
    setLoadError("");
    try {
      const saved = await loadChat();
      if (mounted.current) setMessages(saved);
    } catch (e) {
      if (mounted.current) setLoadError(String(e));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }
  async function send(retry = false, suggestion?: string) {
    const question = (
      suggestion ??
      (retry
        ? [...messages].reverse().find((m) => m.role === "user")?.text
        : input) ??
      ""
    ).trim();
    if (locked.current || loading || loadError || !question) return;
    if (conversationBusy) {
      setError(
        "A previous chat reply is still running. Retry after it finishes.",
      );
      return;
    }
    if (question.length > 500) {
      setError("Keep your question under 500 characters.");
      return;
    }
    locked.current = true;
    conversationBusy = true;
    Keyboard.dismiss();
    setBusy(true);
    setStopping(false);
    setError("");
    let pending: ChatMessage[] | undefined;
    try {
      let saved = await loadChat();
      if (retry && saved.at(-1)?.kind === "error") saved = saved.slice(0, -1);
      if (retry && saved.at(-1)?.role !== "user") {
        if (mounted.current) setMessages(saved);
        return;
      }
      const history = retry ? saved.slice(0, -1) : saved;
      const next = retry
        ? saved
        : [
            ...saved,
            {
              id: Date.now() + "-user",
              role: "user" as const,
              text: question,
              createdAt: Date.now(),
            },
          ].slice(-CHAT_LIMIT);
      // Save the question first so an interrupted reply can be retried after reopening.
      await saveChat(next);
      pending = next;
      if (mounted.current) {
        setMessages(next);
        setInput("");
      }
      const lastRecipe = [...history]
        .reverse()
        .find((m) => m.kind === "recipe" && m.role === "assistant");
      const servings = chatServings(
        question,
        lastRecipe ? recipeServings(lastRecipe.text) : 1,
      );
      let intent = chatIntent(question, !!lastRecipe);
      if (lastRecipe && /\bwithout\b/i.test(question)) intent = "recipe";
      let text: string,
        kind: "recipe" | "text" = "text";
      const instant = quickChatReply(question, store.foods);
      if (instant) {
        text = instant;
      } else if (intent === "change") {
        text =
          "I have not changed your data. Use Add or Edit food for inventory changes. To save a recipe or add its missing ingredients, use the confirmation buttons below that recipe. Meal plans can be added from the planner.";
      } else if (intent === "scale" && lastRecipe) {
        const adjusted = scaleRecipe(
          lastRecipe.text,
          recipeServings(lastRecipe.text),
          servings,
        );
        if (adjusted.unscaled.length)
          throw Error(
            "Some ingredient amounts cannot be scaled. Please use the serving-size tool to review them.",
          );
        text = adjusted.text;
        kind = "recipe";
      } else if (intent === "recipe") {
        const omit = question.match(/\bwithout\s+([a-z-]+)/i)?.[1];
        const avoid = [...allergies, ...(omit ? [omit] : [])];
        const different = /\b(another|different)\b/i.test(question);
        text = await generateRecipe(
          store.foods,
          diet,
          question,
          servings,
          avoid,
          different && lastRecipe ? [lastRecipe.text.split("\n")[0]] : [],
        );
        kind = "recipe";
      } else {
        text = await answerFridgeChat(
          store.foods,
          allergies,
          diet,
          history,
          question,
        );
      }
      const completed = [
        ...next,
        {
          id: Date.now() + "-assistant",
          role: "assistant" as const,
          text,
          createdAt: Date.now(),
          kind,
        },
      ].slice(-CHAT_LIMIT);
      await saveChat(completed);
      if (mounted.current) setMessages(completed);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      if (pending) {
        const helpful = chatFailureReply(e);
        const reply: ChatMessage = {
          id: Date.now() + "-status",
          role: "assistant",
          text:
            helpful ||
            "I could not finish that reply. " +
              reason +
              "\nTry a shorter question, tap Retry reply, or use a quick question below.",
          createdAt: Date.now(),
          kind: helpful ? "text" : "error",
        };
        const completed = [...pending, reply].slice(-CHAT_LIMIT);
        try {
          await saveChat(completed);
          if (mounted.current) setMessages(completed);
        } catch {
          if (mounted.current)
            setError(
              "The reply could not be saved. Your earlier conversation is retained.",
            );
        }
      } else if (mounted.current) setError(reason);
    } finally {
      locked.current = false;
      conversationBusy = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function confirmedAction(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await action();
      Alert.alert("Saved", "Your confirmed change was saved.");
    } catch (e) {
      Alert.alert("Could not save", String(e));
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function clear() {
    Alert.alert(
      "Clear this conversation?",
      "This deletes chat history on this phone. Your food inventory and saved recipes stay available.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear chat",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (locked.current || conversationBusy) {
                setError("Wait for the current reply before clearing chat.");
                return;
              }
              locked.current = true;
              setBusy(true);
              try {
                await clearChat();
                setMessages([]);
                setError("");
                setLoadError("");
              } catch (e) {
                setError(String(e));
              } finally {
                locked.current = false;
                setBusy(false);
              }
            })();
          },
        },
      ],
    );
  }
  return (
    <KeyboardAvoidingView
      style={[
        s.root,
        {
          paddingTop: insets.top,
          paddingBottom: keyboardOpen ? 0 : insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View style={[s.header, landscape && { paddingVertical: 6 }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityRole="button"
        >
          <Text style={s.link}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={[s.title, landscape && { fontSize: 19 }]}>Fridge chat</Text>
        <TouchableOpacity
          onPress={clear}
          disabled={busy || loading}
          accessibilityRole="button"
        >
          <Text style={s.link}>Clear</Text>
        </TouchableOpacity>
      </View>
      {!compact && (
        <>
          {onlineAIConfigured() ? (
            <TouchableOpacity
              onPress={() => void toggleOnlineAI()}
              disabled={busy}
              accessibilityRole="switch"
              accessibilityState={{ checked: onlineAI }}
              style={s.toggle}
            >
              <Text style={s.light}>
                Online AI (Gemini): {onlineAI ? "On" : "Off"} · tap to {onlineAI ? "turn off" : "turn on"}
              </Text>
            </TouchableOpacity>
          ) : null}
          {!landscape && <Text style={s.note}>
            {store.foods.length} saved foods ·{" "}
            {onlineAIConfigured() && onlineAI
              ? "With internet, questions and food names go to Google Gemini for faster, better answers. Without internet, the phone AI answers."
              : "Private chat on this phone · phone AI (Qwen) answers and may be slow or inaccurate."}
          </Text>}
          {!landscape && <Text style={s.note}>
            AI answers can be wrong. Check labels, allergies and cooking instructions. Chat history stays on this phone.
          </Text>}
          <TextInput
            disableFullscreenUI
            accessibilityLabel="Chat dietary preferences"
            value={diet}
            onChangeText={setDiet}
            maxLength={120}
            editable={!busy}
            placeholder="Diet only (optional), e.g. vegetarian, non veg"
            placeholderTextColor="#91a18f"
          style={[s.preferences, landscape && { marginBottom: 4, paddingVertical: 5 }]}
          />
          {allergies.length > 0 && (
            <Text style={s.note}>
              Profile allergy keywords: {allergies.join(", ")}. Check original
              labels.
            </Text>
          )}
        </>
      )}
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: landscape ? 8 : 16, gap: 12, maxWidth: landscape ? 1000 : undefined, width: "100%", alignSelf: "center" }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() =>
          scroll.current?.scrollToEnd({ animated: true })
        }
      >
        {loading ? (
          <ActivityIndicator color="#b6cf97" />
        ) : loadError ? (
          <>
            <Text style={s.error}>{loadError}</Text>
            <TouchableOpacity onPress={() => void load()}>
              <Text style={s.link}>Retry loading history</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            {!messages.length && (
              <>
                <Text style={s.welcome}>Ask about your fridge</Text>
                <Text style={s.note}>
                  Try a meal suggestion, a cooking term or an ingredient
                  substitution. Follow a recipe with “Make it for two people.”
                </Text>
                {[
                  "What can I cook with my fridge ingredients?",
                  "What does simmer mean?",
                  "What can replace yogurt?",
                ].map((q) => (
                  <TouchableOpacity
                    key={q}
                    style={s.suggestion}
                    disabled={busy}
                    onPress={() => void send(false, q)}
                  >
                    <Text style={s.light}>{q}</Text>
                  </TouchableOpacity>
                ))}
              </>
            )}
            {messages.map((message) => (
              <View
                key={message.id}
                style={[
                  s.bubble,
                  message.role === "user" ? s.user : s.assistant,
                ]}
              >
                <Text style={s.role}>
                  {message.role === "user"
                    ? "You"
                    : message.kind === "recipe"
                      ? "Kitchen guide"
                      : message.kind === "error"
                        ? "Reply not finished"
                        : "FridgeChef"}
                </Text>
                <Text selectable style={s.body}>
                  {message.text}
                </Text>
                {message.kind === "recipe" && message.role === "assistant" && (
                  <View style={{ gap: 10, marginTop: 14 }}>
                    <TouchableOpacity
                      disabled={busy}
                      onPress={() =>
                        Alert.alert(
                          "Save this recipe?",
                          message.text.split("\n")[0],
                          [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Save",
                              onPress: () =>
                                void confirmedAction(() =>
                                  store.saveRecipe(message.text),
                                ),
                            },
                          ],
                        )
                      }
                    >
                      <Text style={s.action}>Save recipe</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={busy}
                      onPress={() => {
                        const items = missingIngredients(message.text).filter(
                          (x) => x.toLowerCase() !== "none",
                        );
                        if (!items.length) {
                          Alert.alert(
                            "Shopping list",
                            "This recipe lists no missing ingredients.",
                          );
                          return;
                        }
                        Alert.alert("Add to shopping list?", items.join("\n"), [
                          { text: "Cancel", style: "cancel" },
                          {
                            text: "Add items",
                            onPress: () =>
                              void confirmedAction(() =>
                                store.addShopping(items),
                              ),
                          },
                        ]);
                      }}
                    >
                      <Text style={s.action}>Add missing ingredients</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ))}
            {busy && (
              <View style={s.progress}>
                <ActivityIndicator color="#c0e39b" />
                <Text style={[s.note, { flex: 1, marginBottom: 0 }]}>
                  {stopping
                    ? "Stopping…"
                    : elapsed < 15
                      ? "Thinking on your phone…"
                      : `Still working locally · ${elapsed}s`}
                </Text>
                {conversationBusy && (
                  <TouchableOpacity
                    style={s.stop}
                    disabled={stopping}
                    onPress={() => {
                      setStopping(true);
                      void stopFridgeChat().catch((e) => {
                        setError(String(e));
                        setStopping(false);
                      });
                    }}
                  >
                    <Text style={s.light}>Stop</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
            {!!error && (
              <Text accessibilityRole="alert" style={s.error}>
                {error}
              </Text>
            )}
            {!busy &&
              (messages.at(-1)?.role === "user" ||
                messages.at(-1)?.kind === "error") && (
                <TouchableOpacity
                  style={s.suggestion}
                  onPress={() => void send(true)}
                >
                  <Text style={s.light}>Retry reply</Text>
                </TouchableOpacity>
              )}
          </>
        )}
      </ScrollView>
      {!compact && !landscape && !busy && !loading && !loadError && (
        <ScrollView
          horizontal
          style={{ maxHeight: 56 }}
          contentContainerStyle={{
            gap: 8,
            paddingHorizontal: 12,
            paddingBottom: 8,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {[
            "What is in my fridge?",
            "What expires soon?",
            "What can I cook?",
            "Help",
          ].map((q) => (
            <TouchableOpacity
              key={q}
              style={s.quick}
              onPress={() => void send(false, q)}
            >
              <Text style={s.light}>{q}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
      <View style={[s.composer, landscape && { paddingVertical: 5 }]}>
        <TextInput
            disableFullscreenUI
          accessibilityLabel="Message FridgeChef"
          onFocus={() => setComposerFocused(true)}
          onBlur={() => setComposerFocused(false)}
          style={s.input}
          multiline
          maxLength={500}
          value={input}
          onChangeText={setInput}
          editable={!busy && !loading && !loadError}
          // The keyboard's Enter/Send key sends the message.
          returnKeyType="send"
          submitBehavior="submit"
          onSubmitEditing={() => void send()}
          placeholder="Ask about your food…"
          placeholderTextColor="#677564"
        />
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Send message"
          disabled={busy || loading || !!loadError || !input.trim()}
          style={[
            s.send,
            (busy || loading || !!loadError || !input.trim()) && {
              opacity: 0.45,
            },
          ]}
          onPress={() => void send()}
        >
          <Text style={s.sendText}>Send</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  progress: {
    flexDirection: "row",
    alignItems: "center",
    padding: 10,
    borderRadius: 14,
    backgroundColor: "#2d4030",
  },
  stop: { padding: 12, borderRadius: 10, backgroundColor: "#765144" },
  quick: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: "#354731",
    minHeight: 44,
  },
  root: { flex: 1, backgroundColor: "#19251e" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
  },
  title: { fontSize: 23, fontWeight: "800", color: "#f4f0df" },
  link: { color: "#bbd8a4", fontWeight: "700", padding: 4 },
  note: {
    color: "#c4cfbc",
    fontSize: 12,
    lineHeight: 18,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  preferences: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#65745b",
    borderRadius: 12,
    padding: 10,
    color: "#f4f0df",
  },
  welcome: { fontSize: 22, color: "#f4f0df", fontWeight: "700" },
  suggestion: { padding: 14, borderRadius: 14, backgroundColor: "#354731" },
  toggle: { marginHorizontal: 16, marginBottom: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: "#2f5a43" },
  light: { color: "#f4f0df", lineHeight: 22 },
  bubble: { padding: 16, borderRadius: 18 },
  user: { backgroundColor: "#d9e9c6", marginLeft: 30 },
  assistant: { backgroundColor: "#f4f6ef", marginRight: 12 },
  role: { fontSize: 11, color: "#52624b", fontWeight: "700", marginBottom: 8 },
  body: { fontSize: 15, lineHeight: 24, color: "#203322" },
  action: { color: "#286b52", fontWeight: "700", paddingVertical: 6 },
  error: { color: "#ffc3ad", lineHeight: 22 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: "#41543c",
  },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    borderRadius: 14,
    padding: 12,
    backgroundColor: "#f4f6ef",
    color: "#203322",
    fontSize: 15,
  },
  send: { backgroundColor: "#b5d294", padding: 14, borderRadius: 14 },
  sendText: { color: "#203322", fontWeight: "800" },
});
