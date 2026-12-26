// The tutor's connection to a language model: OpenRouter, called from the browser with the learner's own key. The key
// stays on this device: it is in PRIVATE_KEYS (db.ts), so no backup contains it, and the setup link never does.

import { useSyncExternalStore } from "react";
import { db } from "./db.ts";

const API = "https://openrouter.ai/api/v1";
export const PRIVACY_URL = "https://openrouter.ai/settings/privacy";
export const KEYS_URL = "https://openrouter.ai/settings/keys";

/**
 * Models the tutor offers, in the order they are tried. All free: they need an account, but no payment. All free users
 * share their capacity, so each is often busy. In a test with learner mistakes in all three languages (December 2026)
 * Particle 1 corrected every one and was free about every other time; Nemotron was always free but invented words.
 */
export const MODELS = [
  { id: "particle-ai/particle-1:free", name: "Particle 1", thinks: false },
  { id: "z-ai/glm-5.3:free", name: "GLM 5.3", thinks: true },
  { id: "google/gemma-4-31b-it:free", name: "Gemma 4 31B", thinks: false },
] as const;
export type ModelId = (typeof MODELS)[number]["id"];
export const DEFAULT_MODEL: ModelId = MODELS[0].id;
export const modelById = (id: string | null | undefined) => MODELS.find((m) => m.id === id);

// ---------- State ----------

type State = { key: string | null; signingIn: boolean; error: string | null };
let state: State = { key: null, signingIn: false, error: null };
const listeners = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useTutor(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export async function initTutor() {
  set({ key: ((await db.kv.get("tutor-key"))?.value as string | undefined) ?? null });
}

async function saveKey(key: string) {
  await db.kv.put({ key: "tutor-key", value: key });
  set({ key, error: null });
}

export async function signOut() {
  await db.kv.bulkDelete(["tutor-key", "tutor-login"]);
  set({ key: null, error: null });
}

// ---------- Sign-in (OAuth with PKCE: needs no server and no app secret) ----------

type Login = { verifier: string; state: string; at: number };

const base64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

export async function signIn() {
  if (!crypto.subtle) throw new Error("Signing in needs a secure (https) address.");
  const login: Login = { verifier: random(), state: random(), at: Date.now() };
  await db.kv.put({ key: "tutor-login", value: login });
  const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(login.verifier));
  const url = new URL("https://openrouter.ai/auth");
  url.search = new URLSearchParams({
    callback_url: location.origin + location.pathname,
    code_challenge: base64url(new Uint8Array(challenge)),
    code_challenge_method: "S256",
    state: login.state,
    key_label: "Slova tutor",
    // Free models cost nothing; the limit protects credit the account may have. The learner can change it there.
    limit: "5",
  }).toString();
  location.assign(url);
}

/** True when the page was opened by OpenRouter's redirect; takes the code out of the address and trades it for a key. */
export function finishSignIn(): boolean {
  const q = new URLSearchParams(location.search);
  const code = q.get("code");
  if (!code) return false;
  history.replaceState(history.state, "", location.pathname + location.hash);
  set({ signingIn: true, error: null });
  void (async () => {
    try {
      const login = (await db.kv.get("tutor-login"))?.value as Login | undefined;
      await db.kv.delete("tutor-login");
      if (!login || login.state !== q.get("state")) throw new Error("This sign-in was not started here. Please sign in again.");
      if (Date.now() - login.at > 10 * 60_000) throw new Error("The sign-in took too long. Please sign in again.");
      const res = await call("/auth/keys", { body: { code, code_verifier: login.verifier, code_challenge_method: "S256" }, key: null });
      if (res.status === 403) throw new Error("OpenRouter did not accept the sign-in. Please sign in again.");
      const key = res.ok ? (res.json as { key?: string } | null)?.key : null;
      if (!key) throw new Error(`OpenRouter could not finish the sign-in (error ${res.status}). Please try again.`);
      await saveKey(key);
    } catch (e) {
      set({ error: (e as Error).message });
    } finally {
      set({ signingIn: false });
    }
  })();
  return true;
}

/** For a key made on OpenRouter's website, where the sign-in does not come back to the app. */
export async function saveOwnKey(key: string) {
  await keyInfo(key);
  await saveKey(key);
}

// ---------- Requests ----------

type Reply = { ok: boolean; status: number; json: unknown };

async function call(path: string, { body, key = state.key, signal }: { body?: unknown; key?: string | null; signal?: AbortSignal } = {}): Promise<Reply> {
  let res: Response;
  // Not AbortSignal.any: iPhones before iOS 17.4 lack it.
  const ctl = new AbortController();
  let late = false;
  const timer = setTimeout(() => ((late = true), ctl.abort()), 90_000);
  const cancel = () => ctl.abort();
  signal?.addEventListener("abort", cancel);
  try {
    res = await fetch(API + path, {
      method: body ? "POST" : "GET",
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
    return { ok: res.ok, status: res.status, json: await res.json().catch(() => null) };
  } catch (e) {
    signal?.throwIfAborted();
    if (late) throw new Error("The model took too long to answer. Try again or choose another model.");
    throw new Error(navigator.onLine ? "OpenRouter can't be reached right now." : "You're offline. The tutor needs an internet connection.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export type KeyInfo = { free: { used: number; limit: number; remaining: number } | null };

/** Checks the key and says how many of the day's free requests are left. */
export async function keyInfo(key = state.key): Promise<KeyInfo> {
  const res = await call("/key", { key });
  if (res.status === 401 || res.status === 403) throw new Error("OpenRouter does not accept this key.");
  if (!res.ok) throw new Error(`OpenRouter could not check the key (error ${res.status}).`);
  const data = (res.json as { data?: { free_model_daily_requests?: KeyInfo["free"] } } | null)?.data;
  return { free: data?.free_model_daily_requests ?? null };
}

/** Which of MODELS OpenRouter still offers: free models come and go. */
export async function availableModels(): Promise<Set<string>> {
  const res = await call("/models", { key: null });
  const data = (res.json as { data?: { id: string }[] } | null)?.data;
  if (!res.ok || !data) throw new Error("The model list can't be loaded.");
  return new Set(data.map((m) => m.id));
}

export type Message = { role: "system" | "user" | "assistant"; content: string };

/** The host of the model can't take the request now; another model may. */
class Busy extends Error {}

const ROUND_MS = 6000;
const PATIENCE_MS = 60_000;

/** Asks the chosen model, then the others; while all are busy, the chosen and the first one again for up to a minute. Busy answers don't use up the day. */
export async function chat(chosen: ModelId, messages: Message[], signal?: AbortSignal): Promise<{ text: string; model: ModelId }> {
  const order = [chosen, ...MODELS.map((m) => m.id).filter((id) => id !== chosen)];
  const start = Date.now();
  for (let round = 0; ; round++) {
    for (const model of round ? new Set([chosen, MODELS[0].id]) : order) {
      signal?.throwIfAborted();
      try {
        return { text: await ask(model, messages, signal), model };
      } catch (e) {
        if (!(e instanceof Busy)) throw e;
      }
    }
    if (round === 0 && (await keyInfo().then((i) => i.free?.remaining, () => undefined)) === 0) throw new Error("Today's free requests are used up. Try again tomorrow.");
    if (Date.now() - start + ROUND_MS > PATIENCE_MS) throw new Error("All free models are busy or not available. Try again in a few minutes.");
    // Slow enough for OpenRouter's limit of 20 requests per minute.
    await new Promise((r) => setTimeout(r, ROUND_MS));
  }
}

async function ask(model: ModelId, messages: Message[], signal?: AbortSignal): Promise<string> {
  const res = await call("/chat/completions", { body: { model, messages, max_tokens: 4000, reasoning: modelById(model)?.thinks ? { effort: "low" } : { enabled: false } }, signal });
  type Body = { choices?: { message?: { content?: string | null } }[]; error?: { code?: number; message?: string } };
  const body = res.json as Body | null;
  // A failure at the model's host can arrive as an error inside a 200 response.
  const status = body?.error ? (Number(body.error.code) || res.status) : res.status;
  if ([404, 429, 502, 503].includes(status)) throw new Busy();
  if (!res.ok || body?.error) throw new Error(explain(status, body?.error?.message));
  const text = body?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("The model sent an empty answer. Try again or choose another model.");
  return text;
}

function explain(status: number, message = ""): string {
  if (status === 401) return "OpenRouter no longer accepts this key. Sign out and sign in again.";
  if (status === 402) return "This key has no credit left.";
  return `The model could not answer (error ${status}${message ? `: ${message}` : ""}).`;
}
