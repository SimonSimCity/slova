// Local database (IndexedDB via Dexie). Everything the learner does stays on the device; backups are JSON files.

import Dexie, { type Table } from "dexie";
import type { CourseId, Level } from "./content.ts";

/** FSRS state of one word card (ts-fsrs Card fields, dates as epoch ms) plus the learner's flags. */
export type ReviewState = {
  wordId: string;
  course: CourseId;
  /** 0 new, 1 learning, 2 review, 3 relearning (ts-fsrs State). */
  state: number;
  due: number;
  stability: number;
  difficulty: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  lastReview: number | null;
  introducedAt: number | null;
  favorite: boolean;
  suspended: boolean;
  known: boolean;
  /** Study mode used last time, so the next quiz uses another one. */
  lastMode: string | null;
  updatedAt: number;
};

export type ReviewLog = {
  id?: number;
  course: CourseId;
  wordId: string;
  at: number;
  /** 1 again, 2 hard, 3 good, 4 easy. */
  rating: number;
  mode: string;
  stateBefore: number;
  stability: number;
  intervalDays: number;
  durationMs: number;
  /** Practice outside the schedule (difficult words): does not change the card's state. */
  extra: boolean;
};

/** A finished grammar practice, text quiz, writing task or mock test. */
export type Attempt = {
  id?: number;
  course: CourseId;
  kind: "lesson" | "text" | "test";
  ref: string;
  at: number;
  correct: number;
  total: number;
  /** 0-1 */
  score: number;
  /** Tests: score per section; lessons: number of items answered. */
  detail?: Record<string, number>;
  level?: Level;
};

export type KeyValue = { key: string; value: unknown };

class AppDB extends Dexie {
  states!: Table<ReviewState, string>;
  logs!: Table<ReviewLog, number>;
  attempts!: Table<Attempt, number>;
  kv!: Table<KeyValue, string>;
  constructor() {
    super("slova");
    this.version(1).stores({
      states: "wordId, course, due",
      logs: "++id, course, wordId, at",
      attempts: "++id, course, kind, ref, at",
      kv: "key",
    });
  }
}

export const db = new AppDB();

export function newState(course: CourseId, wordId: string): ReviewState {
  return {
    wordId,
    course,
    state: 0,
    due: Date.now(),
    stability: 0,
    difficulty: 0,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 0,
    lapses: 0,
    lastReview: null,
    introducedAt: null,
    favorite: false,
    suspended: false,
    known: false,
    lastMode: null,
    updatedAt: Date.now(),
  };
}

/** Updates a card's flags (favourite, known, suspended), creating its state if needed. */
export async function setFlags(course: CourseId, wordId: string, flags: Partial<Pick<ReviewState, "favorite" | "known" | "suspended">>) {
  await db.transaction("rw", db.states, async () => {
    const s = (await db.states.get(wordId)) ?? newState(course, wordId);
    await db.states.put({ ...s, ...flags, updatedAt: Date.now() });
  });
}

export function startOfDay(t = Date.now()): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
export const endOfDay = (t = Date.now()) => startOfDay(t) + 86_400_000 - 1;
export const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// ---------- Backup ----------

/** Values that never leave this device: the tutor's key and a sign-in in progress (tutor.ts). */
const PRIVATE_KEYS = ["tutor-key", "tutor-login"];
const isPublic = (v: KeyValue) => !PRIVATE_KEYS.includes(v.key);

export type Backup = {
  format: "slova-backup";
  version: 1;
  createdAt: string;
  states: ReviewState[];
  logs: ReviewLog[];
  attempts: Attempt[];
  kv: KeyValue[];
};

export async function exportBackup(): Promise<Backup> {
  return {
    format: "slova-backup",
    version: 1,
    createdAt: new Date().toISOString(),
    states: await db.states.toArray(),
    logs: await db.logs.toArray(),
    attempts: await db.attempts.toArray(),
    kv: (await db.kv.toArray()).filter(isPublic),
  };
}

/** Replace: wipes everything first. Merge: per card the more recently reviewed state wins; logs and attempts are added if new. */
export async function importBackup(b: Backup, mode: "replace" | "merge") {
  if (b.format !== "slova-backup") throw new Error("This is not a backup of this app.");
  await db.transaction("rw", [db.states, db.logs, db.attempts, db.kv], async () => {
    if (mode === "replace") {
      await Promise.all([db.states.clear(), db.logs.clear(), db.attempts.clear(), db.kv.where("key").noneOf(PRIVATE_KEYS).delete()]);
      await db.states.bulkPut(b.states);
      await db.logs.bulkPut(b.logs.map(({ id: _, ...l }) => l));
      await db.attempts.bulkPut(b.attempts.map(({ id: _, ...a }) => a));
      await db.kv.bulkPut(b.kv.filter(isPublic));
      return;
    }
    const current = new Map((await db.states.toArray()).map((s) => [s.wordId, s]));
    await db.states.bulkPut(b.states.filter((s) => {
      const c = current.get(s.wordId);
      return !c || (s.lastReview ?? 0) > (c.lastReview ?? 0) || (s.lastReview === c.lastReview && s.updatedAt > c.updatedAt);
    }));
    const logKeys = new Set((await db.logs.toArray()).map((l) => `${l.wordId}|${l.at}`));
    await db.logs.bulkAdd(b.logs.filter((l) => !logKeys.has(`${l.wordId}|${l.at}`)).map(({ id: _, ...l }) => l));
    const attKeys = new Set((await db.attempts.toArray()).map((a) => `${a.ref}|${a.at}`));
    await db.attempts.bulkAdd(b.attempts.filter((a) => !attKeys.has(`${a.ref}|${a.at}`)).map(({ id: _, ...a }) => a));
  });
}

/** Clears learning progress (cards, logs, attempts) but keeps the settings. */
export async function resetProgress() {
  await db.transaction("rw", [db.states, db.logs, db.attempts], async () => {
    await Promise.all([db.states.clear(), db.logs.clear(), db.attempts.clear()]);
  });
}
