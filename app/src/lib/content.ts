// Course content: loaded once per course from data/<course>.json (built by tools/build-app-data.ts) and indexed.

import { LANGUAGES } from "../../../content/languages/index.ts";
import type { CourseId, GrammarLesson, Level, LevelTest, Pos, ReadingText, WordEntry, Forms } from "../../../content/schema.ts";
import { APP_LANGUAGES } from "./lang/index.ts";
import { fold, particleRe } from "./text.ts";

export type { CourseId, GrammarLesson, Level, LevelTest, Pos, ReadingText, WordEntry, Forms };
export const LEVELS: Level[] = ["A1", "A2", "B1"];
declare const __COURSES__: string[];
/** The courses this build has content for (vite.config.ts), in LANGUAGES order. */
export const COURSES: { id: CourseId; name: string; native: string }[] = Object.values(LANGUAGES)
  .filter(({ id }) => __COURSES__.includes(id))
  .map(({ id, name, native }) => ({ id, name, native }));

export type CourseData = {
  course: CourseId;
  name: string;
  ttsLang: string;
  sources: string[];
  tags: Record<string, string>;
  words: WordEntry[];
  lessons: GrammarLesson[];
  texts: ReadingText[];
  tests: LevelTest[];
};

export type Course = CourseData & {
  byId: Map<string, WordEntry>;
  /** Folded word form → ids of the word cards it belongs to (all forms of every card). */
  formIndex: Map<string, string[]>;
  /** Folded forms of each card, for finding the headword in an example sentence. */
  formsOf: Map<string, Set<string>>;
  lessonById: Map<string, GrammarLesson>;
  textById: Map<string, ReadingText>;
};

export const POS_LABEL: Record<Pos, string> = {
  noun: "noun",
  verb: "verb",
  adj: "adjective",
  adv: "adverb",
  pron: "pronoun",
  det: "determiner",
  prep: "preposition",
  conj: "conjunction",
  num: "numeral",
  part: "particle",
  interj: "interjection",
  phrase: "phrase",
};

/** The form a card shows: Russian with stress mark; Romanian nouns with article, verbs with "a". */
export const display = (course: CourseId, w: WordEntry) => APP_LANGUAGES[course].display(w);

/** Every string in a forms table (nested), without the article/particle words. */
export function allForms(course: CourseId, f: Forms): string[] {
  const particle = particleRe(LANGUAGES[course].particles?.forms);
  const out: string[] = [];
  const walk = (v: unknown, key: string) => {
    if (typeof v === "string") {
      if (["kind", "gender", "aspect", "group", "government"].includes(key)) return;
      out.push(v);
      // "o carte", "a face", "să facă": also the bare word.
      const m = particle?.exec(v);
      if (m) out.push(m[2]);
    } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(f, "");
  return out;
}

/** Value at a dotted path of a forms table ("singular.prep", "present.sg1", "plDef"). */
export function formAt(f: Forms, path: string): string | null {
  let v: unknown = f;
  for (const p of path.split(".")) v = v && typeof v === "object" ? (v as Record<string, unknown>)[p] : undefined;
  return typeof v === "string" ? v : null;
}

const cache = new Map<CourseId, Promise<Course>>();

export function loadCourse(course: CourseId): Promise<Course> {
  let p = cache.get(course);
  if (!p) {
    p = fetch(`data/${course}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`Could not load the ${course} course (${r.status})`);
        return r.json() as Promise<CourseData>;
      })
      .then(index);
    p.catch(() => cache.delete(course));
    cache.set(course, p);
  }
  return p;
}

function index(d: CourseData): Course {
  const byId = new Map(d.words.map((w) => [w.id, w]));
  const formIndex = new Map<string, string[]>();
  const formsOf = new Map<string, Set<string>>();
  for (const w of d.words) {
    const set = new Set<string>();
    for (const s of [w.lemma, w.stressed ?? "", ...allForms(d.course, w.forms)]) {
      if (!s) continue;
      // Multi-word forms ("не было", "o carte") are indexed whole and, for single-word lookups, by their last word.
      const k = fold(d.course, s);
      set.add(k);
    }
    formsOf.set(w.id, set);
    for (const k of set) {
      const ids = formIndex.get(k);
      if (!ids) formIndex.set(k, [w.id]);
      else if (!ids.includes(w.id)) ids.push(w.id);
    }
  }
  // Most frequent card first.
  for (const ids of formIndex.values()) ids.sort((a, b) => byId.get(a)!.rank - byId.get(b)!.rank);
  return {
    ...d,
    byId,
    formIndex,
    formsOf,
    lessonById: new Map(d.lessons.map((l) => [l.id, l])),
    textById: new Map(d.texts.map((t) => [t.id, t])),
  };
}

/** Deterministic pseudo-random generator (mulberry32), for word of the day and reproducible shuffles. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(xs: readonly T[], rand: () => number = Math.random): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
