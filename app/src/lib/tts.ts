// Text-to-speech with the device's voices (Web Speech API). A second voice reads speaker B in dialogues.

import { useEffect, useState, useSyncExternalStore } from "react";
import { LANGUAGES } from "../../../content/languages/index.ts";
import { getSettings } from "./settings.ts";
import { getValue, setValue } from "./settings.ts";
import { stripStress } from "./text.ts";
import type { CourseId } from "./content.ts";

const synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;

let voices: SpeechSynthesisVoice[] = [];
const voiceListeners = new Set<() => void>();
function loadVoices() {
  if (!synth) return;
  const v = synth.getVoices();
  if (v.length !== voices.length) {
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

export function voicesFor(course: CourseId): SpeechSynthesisVoice[] {
  const lang = LANGUAGES[course].ttsLang.slice(0, 2);
  return voices
    .filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith(lang))
    .sort((a, b) => Number(b.localService) - Number(a.localService));
}

function pick(course: CourseId, speaker: "A" | "B"): SpeechSynthesisVoice | null {
  const list = voicesFor(course);
  const chosen = getSettings().voices[course];
  const first = list.find((v) => v.name === chosen) ?? list[0] ?? null;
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
    () => voices.length,
  );
  if (!synth) return "unavailable";
  return voicesFor(course).length ? "ready" : "missing";
}

let generation = 0;

/** Speaks one text; resolves when done (or cancelled). */
export function speak(course: CourseId, text: string, opts: { rate?: number; speaker?: "A" | "B" } = {}): Promise<void> {
  const s = getSettings();
  if (!synth || !s.speech) return Promise.resolve();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(stripStress(text));
    u.lang = LANGUAGES[course].ttsLang;
    const v = pick(course, opts.speaker ?? "A");
    if (v) u.voice = v;
    u.rate = s.speechRate * (opts.rate ?? 1);
    // Chrome sometimes never fires onend; resolve after a generous timeout.
    const timer = setTimeout(resolve, 2000 + text.length * 150);
    u.onend = u.onerror = () => {
      clearTimeout(timer);
      resolve();
    };
    synth.speak(u);
  });
}

/** Speaks one text, cancelling whatever is playing. */
export function say(course: CourseId, text: string, opts: { rate?: number; speaker?: "A" | "B" } = {}) {
  stop();
  return speak(course, text, opts);
}

/** Reads several texts in a row with pauses; onIndex(i) before each, onIndex(-1) at the end. Cancelled by stop(). */
export async function sequence(course: CourseId, items: { text: string; speaker?: "A" | "B" }[], opts: { gapMs?: number; rate?: number; onIndex?: (i: number) => void } = {}) {
  stop();
  const gen = generation;
  for (let i = 0; i < items.length; i++) {
    if (gen !== generation) return;
    opts.onIndex?.(i);
    await speak(course, items[i].text, { rate: opts.rate, speaker: items[i].speaker });
    if (gen !== generation) return;
    await new Promise((r) => setTimeout(r, opts.gapMs ?? 350));
  }
  if (gen === generation) opts.onIndex?.(-1);
}

export function stop() {
  generation++;
  synth?.cancel();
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
