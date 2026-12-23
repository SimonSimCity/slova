// Spaced repetition: FSRS scheduling (ts-fsrs), the daily queue, and which quiz a card gets.

import { fsrs, Rating, State, type Card, type Grade } from "ts-fsrs";
import { db, endOfDay, newState, startOfDay, type ReviewState } from "./db.ts";
import { display, formAt, LEVELS, shuffle, type Course, type CourseId, type WordEntry } from "./content.ts";
import { getSettings, type Mode } from "./settings.ts";
import { fold, words } from "./text.ts";

export { Rating, State };
export type { Grade };

const LOOKAHEAD = 20 * 60_000;
/** Stability (days) from which a card counts as "mastered". */
export const MATURE = 21;

let scheduler = fsrs({ request_retention: 0.9, enable_fuzz: true });
let schedulerRetention = 0.9;
function getScheduler() {
  const r = getSettings().retention;
  if (r !== schedulerRetention) {
    scheduler = fsrs({ request_retention: r, enable_fuzz: true });
    schedulerRetention = r;
  }
  return scheduler;
}

const toCard = (s: ReviewState): Card => ({
  due: new Date(s.due),
  stability: s.stability,
  difficulty: s.difficulty,
  scheduled_days: s.scheduledDays,
  learning_steps: s.learningSteps,
  reps: s.reps,
  lapses: s.lapses,
  state: s.state as State,
  last_review: s.lastReview ? new Date(s.lastReview) : undefined,
});

const fromCard = (s: ReviewState, c: Card): ReviewState => ({
  ...s,
  due: c.due.getTime(),
  stability: c.stability,
  difficulty: c.difficulty,
  scheduledDays: c.scheduled_days,
  learningSteps: c.learning_steps,
  reps: c.reps,
  lapses: c.lapses,
  state: c.state,
  lastReview: c.last_review ? c.last_review.getTime() : null,
  updatedAt: Date.now(),
});

/** Next due time for each rating, without fuzz (for the button labels). */
export function preview(s: ReviewState, now = Date.now()): Record<Grade, number> {
  const p = fsrs({ request_retention: getSettings().retention, enable_fuzz: false }).repeat(toCard(s), new Date(now));
  return {
    [Rating.Again]: p[Rating.Again].card.due.getTime(),
    [Rating.Hard]: p[Rating.Hard].card.due.getTime(),
    [Rating.Good]: p[Rating.Good].card.due.getTime(),
    [Rating.Easy]: p[Rating.Easy].card.due.getTime(),
  } as Record<Grade, number>;
}

export function formatInterval(ms: number): string {
  const min = ms / 60_000;
  if (min < 60) return `${Math.max(1, Math.round(min))} min`;
  const h = min / 60;
  if (h < 24) return `${Math.round(h)} h`;
  const d = h / 24;
  if (d < 30) return `${Math.round(d)} d`;
  if (d < 365) return `${(d / 30).toFixed(1).replace(/\.0$/, "")} mo`;
  return `${(d / 365).toFixed(1).replace(/\.0$/, "")} y`;
}

/** Applies a rating, stores the new state and the log entry. Extra practice is logged but changes nothing. */
export async function review(s: ReviewState, rating: Grade, mode: string, durationMs: number, extra = false): Promise<ReviewState> {
  const now = Date.now();
  const before = s.state;
  let next = s;
  if (!extra) {
    const item = getScheduler().next(toCard(s), new Date(now), rating);
    next = { ...fromCard(s, item.card), introducedAt: s.introducedAt ?? now, lastMode: mode };
    await db.states.put(next);
  }
  await db.logs.add({
    course: s.course,
    wordId: s.wordId,
    at: now,
    rating,
    mode,
    stateBefore: before,
    stability: next.stability,
    intervalDays: Math.max(0, (next.due - now) / 86_400_000),
    durationMs: Math.min(durationMs, 120_000),
    extra,
  });
  return next;
}

export type Status = "new" | "learning" | "mature" | "known" | "suspended";
export function status(s: ReviewState | undefined): Status {
  if (!s) return "new";
  if (s.suspended) return "suspended";
  if (s.known) return "known";
  if (s.state === State.New && !s.introducedAt) return "new";
  if (s.state === State.Review && s.stability >= MATURE) return "mature";
  return "learning";
}
export const STATUS_LABEL: Record<Status, string> = { new: "New", learning: "Learning", mature: "Mastered", known: "Known", suspended: "Suspended" };

/** A card the learner keeps forgetting. */
export const isDifficult = (s: ReviewState | undefined) => !!s && s.lapses >= 4 && s.stability < MATURE && !s.suspended && !s.known;

export type Plan = {
  learning: ReviewState[];
  reviews: ReviewState[];
  newWords: WordEntry[];
  reviewsDone: number;
  newDone: number;
  /** All due reviews, before the daily cap. */
  reviewsDue: number;
};

/** What is due now for a course: learning steps, reviews (capped per day) and new words (per day). */
export async function plan(course: Course, extra = 0): Promise<Plan> {
  const c = getSettings().courses[course.course];
  const now = Date.now();
  const states = await db.states.where("course").equals(course.course).toArray();
  const byId = new Map(states.map((s) => [s.wordId, s]));
  const active = states.filter((s) => !s.suspended && !s.known && course.byId.has(s.wordId));
  const learning = active.filter((s) => (s.state === State.Learning || s.state === State.Relearning) && s.due <= now + LOOKAHEAD).sort((a, b) => a.due - b.due);
  const dueReviews = active.filter((s) => s.state === State.Review && s.due <= endOfDay(now)).sort((a, b) => a.due - b.due);
  const today = startOfDay(now);
  const logs = await db.logs.where("at").aboveOrEqual(today).filter((l) => l.course === course.course && !l.extra).toArray();
  const reviewsDone = logs.filter((l) => l.stateBefore === State.Review).length;
  const newDone = states.filter((s) => s.introducedAt && s.introducedAt >= today).length;
  const reviews = dueReviews.slice(0, Math.max(0, c.reviewsPerDay + extra * 10 - reviewsDone));
  const max = LEVELS.indexOf(c.level);
  const fresh = course.words
    .filter((w) => {
      const s = byId.get(w.id);
      return !s || (!s.introducedAt && s.state === State.New && !s.known && !s.suspended);
    })
    .sort((a, b) => {
      const la = LEVELS.indexOf(a.level) <= max ? 0 : 1;
      const lb = LEVELS.indexOf(b.level) <= max ? 0 : 1;
      return la - lb || LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.rank - b.rank;
    });
  const newWords = fresh.slice(0, Math.max(0, c.newPerDay + extra - newDone));
  return { learning, reviews, newWords, reviewsDone, newDone, reviewsDue: dueReviews.length };
}

export type QueueItem = { wordId: string; kind: "intro" | "quiz" };

/** Learning cards first, then reviews with the new words spread evenly between them. */
export function buildQueue(p: Plan): QueueItem[] {
  const q: QueueItem[] = p.learning.map((s) => ({ wordId: s.wordId, kind: "quiz" }));
  const reviews = p.reviews.map((s) => ({ wordId: s.wordId, kind: "quiz" as const }));
  const fresh = p.newWords.map((w) => ({ wordId: w.id, kind: "intro" as const }));
  if (!fresh.length) return [...q, ...reviews];
  const gap = reviews.length / (fresh.length + 1);
  let r = 0;
  fresh.forEach((f, i) => {
    const until = Math.round(gap * (i + 1));
    while (r < until) q.push(reviews[r++]);
    q.push(f);
  });
  while (r < reviews.length) q.push(reviews[r++]);
  return q;
}

/** After a rating: re-queue the card if it is due again within the session. Returns the position or -1. */
export function requeuePosition(s: ReviewState, now = Date.now()): number {
  if (s.due > now + LOOKAHEAD) return -1;
  return s.due - now <= 2 * 60_000 ? 3 : 6;
}

export async function getState(course: CourseId, wordId: string): Promise<ReviewState> {
  return (await db.states.get(wordId)) ?? newState(course, wordId);
}

export async function markIntroduced(s: ReviewState): Promise<ReviewState> {
  const next = { ...s, introducedAt: s.introducedAt ?? Date.now(), updatedAt: Date.now() };
  await db.states.put(next);
  return next;
}

// ---------- Quizzes ----------

export type Quiz =
  | { mode: "choice"; prompt: string; options: string[]; answer: number; audio: boolean }
  | { mode: "listen"; options: string[]; answer: number }
  | { mode: "flash"; direction: "toEn" | "fromEn" }
  | { mode: "type"; prompt: string; accepted: string[] }
  | { mode: "cloze"; before: string; after: string; en: string; accepted: string[]; full: string }
  | { mode: "forms"; label: string; frame: string | null; accepted: string[] };

/** Modes that fit how well the card is known: recognition while new, production once established. */
function candidates(s: ReviewState): Mode[] {
  if (s.reps === 0) return ["choice"];
  if (s.state !== State.Review || s.stability < 3) return ["flash", "listen", "choice"];
  if (s.stability < MATURE) return ["flash", "cloze", "type", "flash"];
  return ["type", "forms", "cloze", "flash"];
}

export function makeQuiz(course: Course, w: WordEntry, s: ReviewState, opts: { listening: boolean }): Quiz {
  const set = getSettings();
  const all = candidates(s).filter((m) => set.modes[m] && (m !== "listen" || opts.listening));
  const options: Quiz[] = [];
  for (const m of shuffle(all)) {
    const q = build(course, w, m);
    if (q) options.push(q);
  }
  const fresh = options.filter((q) => q.mode !== s.lastMode);
  return fresh[0] ?? options[0] ?? build(course, w, "choice") ?? { mode: "flash", direction: "toEn" };
}

function build(course: Course, w: WordEntry, mode: Mode): Quiz | null {
  const dir = getSettings().direction;
  switch (mode) {
    case "flash":
      return { mode: "flash", direction: dir === "both" ? (Math.random() < 0.5 ? "toEn" : "fromEn") : dir };
    case "choice":
    case "listen": {
      const opts = distractors(course, w);
      if (opts.length < 3) return null;
      const options = shuffle([w.translations[0], ...opts]);
      const answer = options.indexOf(w.translations[0]);
      return mode === "choice" ? { mode, prompt: display(w), options, answer, audio: true } : { mode, options, answer };
    }
    case "type":
      return { mode: "type", prompt: w.translations.join("; "), accepted: accepted(w) };
    case "cloze":
      return cloze(course, w);
    case "forms":
      return formsQuiz(w);
  }
}

/** Accepted typed answers for a card: the display form and the bare lemma. */
export function accepted(w: WordEntry): string[] {
  return [...new Set([display(w), w.stressed ?? w.lemma, w.lemma])];
}

function distractors(course: Course, w: WordEntry): string[] {
  const mine = new Set(w.translations.map((t) => t.toLowerCase()));
  const pool = course.words.filter((x) => x.pos === w.pos && x.id !== w.id && !x.translations.some((t) => mine.has(t.toLowerCase())));
  const near = pool.filter((x) => Math.abs(x.rank - w.rank) < 600);
  const picks: string[] = [];
  for (const x of shuffle(near.length >= 3 ? near : pool)) {
    const t = x.translations[0];
    if (!picks.includes(t)) picks.push(t);
    if (picks.length === 3) break;
  }
  return picks;
}

function cloze(course: Course, w: WordEntry): Quiz | null {
  const forms = course.formsOf.get(w.id);
  if (!forms) return null;
  for (const ex of shuffle(w.examples)) {
    const hit = words(ex.text).find((t) => forms.has(fold(course.course, t)));
    if (!hit) continue;
    const i = ex.text.indexOf(hit);
    return { mode: "cloze", before: ex.text.slice(0, i), after: ex.text.slice(i + hit.length), en: ex.en, accepted: [hit], full: ex.text };
  }
  return null;
}

/** Forms worth asking for, per kind of table: [path, label, frame]. */
const FORM_QUESTIONS: Record<string, [string, string, string | null][]> = {
  "ru-noun": [
    ["singular.gen", "genitive singular", "нет ___"],
    ["singular.prep", "prepositional singular", "в / о ___"],
    ["plural.nom", "nominative plural", null],
    ["singular.ins", "instrumental singular", "с ___"],
    ["plural.gen", "genitive plural", "мно́го ___"],
  ],
  "ru-verb": [
    ["nonPast.sg1", "1st person singular", "я ___"],
    ["nonPast.sg2", "2nd person singular", "ты ___"],
    ["nonPast.pl3", "3rd person plural", "они́ ___"],
    ["past.f", "past, feminine", "она́ ___"],
    ["imperative.sg", "imperative (ты)", null],
  ],
  "ru-adj": [
    ["long.f", "feminine", null],
    ["long.n", "neuter", null],
    ["long.pl", "plural", null],
    ["short.m", "short form, masculine", null],
  ],
  "ro-noun": [
    ["sgDef", "singular with the definite article", null],
    ["plIndef", "plural", "două ___"],
    ["plDef", "plural with the definite article", null],
  ],
  "ro-verb": [
    ["present.sg1", "present, 1st person singular", "eu ___"],
    ["present.sg3", "present, 3rd person singular", "el / ea ___"],
    ["present.pl1", "present, 1st person plural", "noi ___"],
    ["participle", "past participle", "am ___"],
    ["conjunctive3", "subjunctive, 3rd person", null],
  ],
  "ro-adj": [
    ["fSg", "feminine singular", null],
    ["mPl", "masculine plural", null],
    ["fPl", "feminine plural", null],
  ],
};

function formsQuiz(w: WordEntry): Quiz | null {
  const qs = FORM_QUESTIONS[w.forms.kind];
  if (!qs) return null;
  const base = fold("ru", display(w));
  for (const [path, label, frame] of shuffle(qs)) {
    const v = formAt(w.forms, path);
    if (!v || v === "—" || fold("ru", v) === base) continue;
    return { mode: "forms", label, frame, accepted: [v] };
  }
  return null;
}
