import AsyncStorage from "@react-native-async-storage/async-storage";
import { GEMINI_API_KEY } from "./geminiConfig";

// Optional online AI (Google Gemini, free tier). Every caller must fall back to the
// on-device features when this throws, so the app keeps working without internet.
const API = "https://generativelanguage.googleapis.com/v1beta/";
const SETTING = "fridgechef-online-ai";
const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite"];

let enabled = true;
let settingLoaded = false;
let models: string[] | undefined;
let pausedUntil = 0;
const running = new Set<AbortController>();

export type OnlineTurn = { role: "user" | "assistant"; text: string };

export function onlineAIConfigured(key = GEMINI_API_KEY) {
  // Older keys start with "AIza", newer ones with "AQ.".
  return /^(?:AIza|AQ\.)[0-9A-Za-z._-]{20,}$/.test(key.trim());
}

export async function loadOnlineAISetting() {
  if (!settingLoaded) {
    try {
      enabled = (await AsyncStorage.getItem(SETTING)) !== "off";
    } catch {
      enabled = true;
    }
    settingLoaded = true;
  }
  return enabled;
}

export async function setOnlineAIEnabled(value: boolean) {
  enabled = value;
  settingLoaded = true;
  await AsyncStorage.setItem(SETTING, value ? "on" : "off");
}

export async function onlineAIReady() {
  return onlineAIConfigured() && (await loadOnlineAISetting()) && Date.now() >= pausedUntil;
}

export function cancelOnlineAI() {
  for (const controller of running) controller.abort();
  running.clear();
}

async function request(path: string, body?: unknown, timeoutMs = 25000) {
  const controller = new AbortController();
  running.add(controller);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(API + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY.trim(),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, any>;
    return { status: response.status, data };
  } finally {
    clearTimeout(timer);
    running.delete(controller);
  }
}

// Order the account's available Gemini models: Flash-Lite first (about 1 s per answer; full Flash
// models think for 20+ s), stable before preview, newest first.
export function chooseModels(names: string[]) {
  const usable = names
    .map((name) => name.replace(/^models\//, ""))
    .filter((name) => /^gemini-\d+(?:\.\d+)?-flash(?:-lite)?(?:-preview)?(?:-\d{2}-\d{4})?$/.test(name));
  const version = (name: string) => Number(name.match(/^gemini-(\d+(?:\.\d+)?)/)?.[1] || 0);
  return usable
    .sort((a, b) =>
      Number(b.includes("lite")) - Number(a.includes("lite")) ||
      Number(a.includes("preview")) - Number(b.includes("preview")) ||
      version(b) - version(a) ||
      a.length - b.length,
    )
    .slice(0, 3);
}

async function availableModels() {
  if (models) return models;
  try {
    const { status, data } = await request("models?pageSize=200", undefined, 8000);
    if (status === 200 && Array.isArray(data.models)) {
      const chosen = chooseModels(
        data.models
          .filter((m: any) => Array.isArray(m?.supportedGenerationMethods) &&
            m.supportedGenerationMethods.includes("generateContent"))
          .map((m: any) => String(m.name)),
      );
      if (chosen.length) {
        models = chosen;
        return models;
      }
    }
    if (status === 400 || status === 401 || status === 403)
      throw Error("The Gemini API key was not accepted.");
  } catch (error) {
    if (error instanceof Error && /not accepted/.test(error.message)) throw error;
  }
  return FALLBACK_MODELS;
}

export async function askOnlineAI(options: {
  system: string;
  turns: OnlineTurn[];
  json?: boolean;
  temperature?: number;
  images?: { mimeType: string; base64: string }[];
  timeoutMs?: number;
}) {
  if (!(await onlineAIReady())) throw Error("Online AI is off or unavailable.");
  const body = {
    systemInstruction: { parts: [{ text: options.system }] },
    contents: options.turns
      .filter((turn) => turn.text.trim())
      .map((turn, index, all) => ({
        role: turn.role === "assistant" ? "model" : "user",
        parts: [
          { text: turn.text.slice(0, 4000) },
          // Photos go with the latest user message.
          ...(index === all.length - 1
            ? (options.images || []).map((image) => ({
                inline_data: { mime_type: image.mimeType, data: image.base64 },
              }))
            : []),
        ],
      })),
    generationConfig: {
      temperature: options.temperature ?? 0.4,
      maxOutputTokens: 4096,
      ...(options.json ? { responseMimeType: "application/json" } : {}),
    },
  };
  let lastError = "Online AI did not answer.";
  for (const model of await availableModels()) {
    const { status, data } = await request(
      "models/" + encodeURIComponent(model) + ":generateContent",
      body,
      options.timeoutMs,
    );
    if (status === 200) {
      const text = (data.candidates?.[0]?.content?.parts || [])
        .filter((part: any) => typeof part?.text === "string" && !part.thought)
        .map((part: any) => part.text)
        .join("")
        .trim();
      if (text) return text;
      lastError = "Online AI returned an empty answer.";
      continue;
    }
    lastError = String(data.error?.message || "Online AI error " + status);
    if (status === 400 || status === 401 || status === 403) {
      if (/api key/i.test(lastError)) pausedUntil = Date.now() + 10 * 60000;
      break;
    }
    // 404: model retired; 429: quota; 5xx: busy. Try the next model, then give up.
    if (status === 429) pausedUntil = Date.now() + 30000;
  }
  throw Error(lastError);
}
