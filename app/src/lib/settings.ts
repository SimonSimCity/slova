// Settings: one object in the kv table, mirrored in memory so every component reads it synchronously.

import { useSyncExternalStore } from "react";
import { LANGUAGES } from "../../../content/languages/index.ts";
import { db } from "./db.ts";
import { COURSES } from "./content.ts";
import type { CourseId, Level } from "./content.ts";
import { DEFAULT_MODEL } from "./tutor.ts";

export const MODES = ["choice", "flash", "listen", "type", "cloze", "forms"] as const;
export type Mode = (typeof MODES)[number];
export const MODE_LABEL: Record<Mode, string> = {
  choice: "Multiple choice",
  flash: "Flashcards",
  listen: "Listening",
  type: "Typing",
  cloze: "Fill the gap",
  forms: "Word forms",
};

export type CourseSettings = { level: Level; newPerDay: number; reviewsPerDay: number };

export type Settings = {
  course: CourseId;
  courses: Record<CourseId, CourseSettings>;
  dailyGoal: number;
  retention: number;
  /** Flashcard direction: target→English, English→target, or both. */
  direction: "both" | "toEn" | "fromEn";
  modes: Record<Mode, boolean>;
  speech: boolean;
  speechRate: number;
  /** Natural (Piper) voice chosen per course where there is a choice; Russian always uses a woman's and a man's. */
  naturalVoices: Partial<Record<CourseId, string>>;
  /** Voice names chosen per course; null = automatic. */
  voices: Partial<Record<CourseId, string | null>>;
  theme: "system" | "light" | "dark";
  /** Show the on-screen Cyrillic keyboard under Russian answer fields. */
  cyrillicKeyboard: boolean;
  /** Model id the tutor uses (MODELS in tutor.ts); its key is stored apart from the settings. */
  tutorModel: string;
  /** How the tutor addresses the learner; asked before the first scene. */
  tutorGender: "f" | "m" | null;
  /** Show corrections during a scene, not only in its summary. */
  tutorCorrections: boolean;
};

export const DEFAULTS: Settings = {
  course: "ru",
  courses: Object.fromEntries(Object.keys(LANGUAGES).map((id) => [id, { level: "A1", newPerDay: 10, reviewsPerDay: 200 }])) as Record<CourseId, CourseSettings>,
  dailyGoal: 20,
  retention: 0.9,
  direction: "both",
  modes: { choice: true, flash: true, listen: true, type: true, cloze: true, forms: true },
  speech: true,
  speechRate: 1,
  naturalVoices: {},
  voices: {},
  theme: "system",
  cyrillicKeyboard: false,
  tutorModel: DEFAULT_MODEL,
  tutorGender: null,
  tutorCorrections: true,
};

let current: Settings = DEFAULTS;
const listeners = new Set<() => void>();

export async function initSettings() {
  const row = await db.kv.get("settings");
  const saved = (row?.value ?? {}) as Partial<Settings>;
  current = {
    ...DEFAULTS,
    ...saved,
    courses: Object.fromEntries(Object.entries(DEFAULTS.courses).map(([id, d]) => [id, { ...d, ...saved.courses?.[id as CourseId] }])) as Record<CourseId, CourseSettings>,
    modes: { ...DEFAULTS.modes, ...saved.modes },
  };
  // A saved course this build has no content for (yet): the first one it has.
  if (!COURSES.some((c) => c.id === current.course)) current.course = COURSES[0]?.id ?? current.course;
  applyTheme();
}

export const getSettings = () => current;

export function updateSettings(patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) {
  const p = typeof patch === "function" ? patch(current) : patch;
  current = { ...current, ...p };
  applyTheme();
  listeners.forEach((l) => l());
  void db.kv.put({ key: "settings", value: current });
}

export function updateCourseSettings(course: CourseId, patch: Partial<CourseSettings>) {
  updateSettings((s) => ({ courses: { ...s.courses, [course]: { ...s.courses[course], ...patch } } }));
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

function applyTheme() {
  const root = document.documentElement;
  if (current.theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", current.theme);
  root.dataset.course = current.course;
}

// ---------- Small persisted values (listening pause, word-of-the-day reveal) ----------

export async function getValue<T>(key: string, fallback: T): Promise<T> {
  return ((await db.kv.get(key))?.value as T) ?? fallback;
}
export const setValue = (key: string, value: unknown) => db.kv.put({ key, value });
