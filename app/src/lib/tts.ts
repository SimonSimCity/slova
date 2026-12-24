// Text-to-speech with the device's voices (Web Speech API). A second voice reads speaker B in dialogues.

import { useEffect, useState, useSyncExternalStore } from "react";
import { LANGUAGES } from "../../../content/languages/index.ts";
import { getSettings } from "./settings.ts";
import { getValue, setValue } from "./settings.ts";
import { stripStress } from "./text.ts";
import type { CourseId } from "./content.ts";
import { castVoices, hashGender, textGender, type Gender } from "./gender.ts";
import { clip, courseVoices, naturalReady, play, stopAudio, useNatural } from "./piper.ts";

const synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;

let voices: SpeechSynthesisVoice[] = [];
let voicesSig = "";
const voiceListeners = new Set<() => void>();
function loadVoices() {
  if (!synth) return;
  // iOS lists voices twice, sometimes in two qualities (Milena, Milena): keep one per name and language, the best.
  const seen = new Set<string>();
  const quality = (x: SpeechSynthesisVoice) => ["premium", "enhanced"].findIndex((q) => (x.voiceURI ?? "").toLowerCase().includes(`.${q}.`)) >>> 0;
  const v = [...synth.getVoices()].sort((a, b) => quality(a) - quality(b)).filter((x) => {
    const keys = [x.voiceURI, x.name + "|" + x.lang].filter(Boolean);
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
  const sig = v.map((x) => x.voiceURI + x.name + x.lang).join(",");
  if (sig !== voicesSig) {
    voicesSig = sig;
    voices = v;
    voiceListeners.forEach((l) => l());
  }
}
if (synth) {
  loadVoices();
  synth.addEventListener?.("voiceschanged", loadVoices);
  // Some browsers fill the list late and never fire the event.
  let tries = 0;
  const poll = setInterval(() => {
    loadVoices();
    if (voices.length || ++tries > 20) clearInterval(poll);
  }, 250);
}

/** The id a chosen voice is stored under. */
export const voiceId = (v: SpeechSynthesisVoice) => v.voiceURI || v.name;

/** A voice's name for the voice picker, with its quality or region where two share a name (iOS: Milena, Milena). */
export function voiceLabel(v: SpeechSynthesisVoice, list: SpeechSynthesisVoice[]): string {
  if (list.filter((x) => x.name === v.name).length < 2) return v.name;
  const quality = /\b(premium|enhanced|compact|eloquence)\b/i.exec(v.voiceURI ?? "")?.[1];
  return `${v.name} (${quality ? quality.toLowerCase() : v.lang})`;
}

/** Whether the browser has listed its voices yet. */
export const voicesListed = () => voices.length > 0;

/** Waits (up to 2 s) for the browser's voice list: Chrome fills it a moment after the page loads. */
function voicesReady(): Promise<void> {
  if (voices.length) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      voiceListeners.delete(done);
      clearTimeout(t);
      resolve();
    };
    const t = setTimeout(done, 2000);
    voiceListeners.add(done);
  });
}

export function voicesFor(course: CourseId): SpeechSynthesisVoice[] {
  const lang = LANGUAGES[course].ttsLang.slice(0, 2);
  return voices
    .filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith(lang))
    .sort((a, b) => Number(b.localService) - Number(a.localService));
}

function pick(course: CourseId, speaker: "A" | "B"): SpeechSynthesisVoice | null {
  const list = voicesFor(course);
  const chosen = getSettings().voices[course];
  const first = list.find((v) => voiceId(v) === chosen) ?? list.find((v) => v.name === chosen) ?? list[0] ?? null;
  if (speaker === "A") return first;
  return list.find((v) => v !== first) ?? first;
}

export type TtsStatus = "ready" | "missing" | "unavailable";
export function useTts(course: CourseId): TtsStatus {
  useSyncExternalStore(
    (l) => {
      voiceListeners.add(l);
      return () => voiceListeners.delete(l);
    },
    () => voicesSig,
  );
  const natural = useNatural(course);
  if (natural.state === "ready" && getSettings().speech) return "ready";
  if (!synth) return "unavailable";
  return voicesFor(course).length ? "ready" : "missing";
}

let generation = 0;

/** How to say a text: speed, dialogue speaker (device voices: A and B differ), voice gender (natural voices). */
export type SpeakOpts = { rate?: number; speaker?: "A" | "B"; gender?: Gender | null };

// What is playing now, so a speaker button can turn into a stop button.
let playing: string | null = null;
const playingListeners = new Set<() => void>();
const setPlaying = (k: string | null) => {
  if (k === playing) return;
  playing = k;
  playingListeners.forEach((l) => l());
};
const playKey = (course: CourseId, text: string) => course + "\u0000" + text;

/** Whether this text is being spoken now. */
export function useSpeaking(course: CourseId, text: string): boolean {
  const k = useSyncExternalStore(
    (l) => {
      playingListeners.add(l);
      return () => playingListeners.delete(l);
    },
    () => playing,
  );
  return k === playKey(course, text);
}

/**
 * Speaks one text; resolves when done (or cancelled). Without a voice for the language it stays silent: the browser
 * would otherwise read the text with its default (English) voice.
 */
export function speak(course: CourseId, text: string, opts: SpeakOpts = {}): Promise<void> {
  const s = getSettings();
  if (!s.speech) return Promise.resolve();
  if (naturalReady(course)) return speakNatural(course, text, opts);
  if (!synth) return Promise.resolve();
  // Speak right away when the voices are known: iOS only speaks from inside the tap that asked for it.
  if (voices.length) return utter(course, text, opts);
  const gen = generation;
  return voicesReady().then(() => (gen === generation ? utter(course, text, opts) : undefined));
}

// ---------- natural voices (Piper) ----------

/** The text a natural voice reads: Russian keeps its stress marks, which Piper follows (за́мок / замо́к). */
const naturalText = (course: CourseId, text: string) => (course === "ru" ? text : stripStress(text));

/** The voice for a text: Russian picks a woman's or a man's by the grammar (я была́ / я был), else alternates. */
async function naturalVoice(course: CourseId, text: string, gender: Gender | null | undefined): Promise<string> {
  const v = courseVoices(course);
  if (!v.f) return v.m;
  const g = gender ?? (await textGender(course, [text])) ?? hashGender(text);
  return g === "f" ? v.f : v.m;
}

async function speakNatural(course: CourseId, text: string, opts: SpeakOpts): Promise<void> {
  const gen = generation;
  const key = playKey(course, text);
  setPlaying(key);
  try {
    const wav = await clip(course, await naturalVoice(course, text, opts.gender), naturalText(course, text));
    if (gen !== generation) return;
    await play(wav, getSettings().speechRate * (opts.rate ?? 1));
  } catch (e) {
    console.error(e);
  } finally {
    if (playing === key) setPlaying(null);
  }
}

/** Makes the clip for a text ahead of time (the next card), so it plays without a wait. */
export function prefetch(course: CourseId, text: string, opts: SpeakOpts = {}) {
  if (!getSettings().speech || !naturalReady(course)) return;
  void naturalVoice(course, text, opts.gender).then((v) => clip(course, v, naturalText(course, text)).catch(() => {}));
}

// The utterance playing now: Safari stops calling onend for an utterance nothing refers to.
let current: SpeechSynthesisUtterance | null = null;

// iPhone and iPad: the silent switch mutes the device voice, and a page cannot tell whether it is on.
const IOS = typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
let silentNoteShown = false;
function silentNote() {
  if (!IOS || silentNoteShown) return;
  silentNoteShown = true;
  void import("../ui/kit.tsx").then(({ toast }) => toast("No sound? Silent mode mutes this voice. The natural voice (Settings → Speech) plays anyway."));
}

function utter(course: CourseId, text: string, opts: SpeakOpts): Promise<void> {
  const v = pick(course, opts.speaker ?? "A");
  if (!synth || !v) return Promise.resolve();
  silentNote();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(stripStress(text));
    u.lang = v.lang || LANGUAGES[course].ttsLang;
    u.voice = v;
    u.rate = getSettings().speechRate * (opts.rate ?? 1);
    const key = playKey(course, text);
    const done = () => {
      clearTimeout(timer);
      if (current === u) current = null;
      if (playing === key) setPlaying(null);
      resolve();
    };
    // Chrome sometimes never fires onend; resolve after a generous timeout.
    const timer = setTimeout(done, 2000 + text.length * 150);
    u.onstart = () => setPlaying(key);
    u.onend = u.onerror = done;
    current = u;
    setPlaying(key);
    synth.speak(u);
  });
}

/** Speaks one text, cancelling whatever is playing. */
export function say(course: CourseId, text: string, opts: SpeakOpts = {}) {
  stop();
  return speak(course, text, opts);
}

/** Speaks a text, or stops it if it is playing. */
export function toggle(course: CourseId, text: string, opts: SpeakOpts = {}) {
  if (playing === playKey(course, text)) stop();
  else void say(course, text, opts);
}

/** Reads several texts in a row with pauses; onIndex(i) before each, onIndex(-1) at the end. Cancelled by stop(). */
export async function sequence(course: CourseId, items: { text: string; speaker?: "A" | "B"; gender?: Gender | null }[], opts: { gapMs?: number; rate?: number; onIndex?: (i: number) => void } = {}) {
  stop();
  const gen = generation;
  // Natural voices: one voice per speaker for the whole dialogue (or text), chosen from all their lines.
  const cast = items.some((x) => x.gender === undefined) ? await castVoices(course, items.map((x) => ({ speaker: x.speaker ?? null, text: x.text }))) : null;
  const genderOf = (x: (typeof items)[number]) => (x.gender !== undefined ? x.gender : (cast?.get(x.speaker ?? null) ?? null));
  for (let i = 0; i < items.length; i++) {
    if (gen !== generation) return;
    opts.onIndex?.(i);
    const next = items[i + 1];
    if (next) prefetch(course, next.text, { gender: genderOf(next) });
    await speak(course, items[i].text, { rate: opts.rate, speaker: items[i].speaker, gender: genderOf(items[i]) });
    if (gen !== generation) return;
    await new Promise((r) => setTimeout(r, opts.gapMs ?? 350));
  }
  if (gen === generation) opts.onIndex?.(-1);
}

export function stop() {
  generation++;
  setPlaying(null);
  stopAudio();
  // Only when something plays: on iOS, cancel() right before speak() swallows the new utterance.
  if (synth && (synth.speaking || synth.pending)) synth.cancel();
}

if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => document.hidden && stop());

// ---------- "Can't listen right now": pauses listening tasks for 30 minutes ----------

let pausedUntil = 0;
const pauseListeners = new Set<() => void>();
void getValue("listenPausedUntil", 0).then((v) => {
  pausedUntil = v;
  pauseListeners.forEach((l) => l());
});

export function pauseListening(minutes = 30) {
  pausedUntil = minutes ? Date.now() + minutes * 60_000 : 0;
  void setValue("listenPausedUntil", pausedUntil);
  pauseListeners.forEach((l) => l());
}

/** Time until which listening tasks are paused, or 0. Re-renders when the pause ends. */
export function useListeningPause(): number {
  const until = useSyncExternalStore(
    (l) => {
      pauseListeners.add(l);
      return () => pauseListeners.delete(l);
    },
    () => pausedUntil,
  );
  const [, tick] = useState(0);
  useEffect(() => {
    if (until <= Date.now()) return;
    const t = setTimeout(() => tick((x) => x + 1), until - Date.now() + 50);
    return () => clearTimeout(t);
  }, [until]);
  return until > Date.now() ? until : 0;
}

/** Whether listening tasks can run: voice present, speech on, not paused. */
export function useCanListen(course: CourseId): boolean {
  const status = useTts(course);
  const paused = useListeningPause();
  return status === "ready" && !paused && getSettings().speech;
}
