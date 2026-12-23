// Live queries and derived numbers shared by several screens: card states, attempts, daily activity, streak, level progress.

import { useLiveQuery } from "dexie-react-hooks";
import { db, dayKey, startOfDay, type Attempt, type ReviewState } from "./db.ts";
import { LEVELS, type Course, type CourseId, type Level } from "./content.ts";
import { status, type Status } from "./srs.ts";

/** All card states of a course, keyed by word id (live). */
export function useStates(course: CourseId): Map<string, ReviewState> | undefined {
  return useLiveQuery(async () => new Map((await db.states.where("course").equals(course).toArray()).map((s) => [s.wordId, s])), [course]);
}

/** All attempts of a course, newest first (live). */
export function useAttempts(course: CourseId): Attempt[] | undefined {
  return useLiveQuery(async () => (await db.attempts.where("course").equals(course).toArray()).sort((a, b) => b.at - a.at), [course]);
}

/** Best score per ref (lesson id, text id, test id) from a list of attempts. */
export function bestScores(attempts: Attempt[] | undefined, kind: Attempt["kind"]): Map<string, { best: number; count: number }> {
  const m = new Map<string, { best: number; count: number }>();
  for (const a of attempts ?? []) {
    if (a.kind !== kind) continue;
    const e = m.get(a.ref) ?? { best: 0, count: 0 };
    m.set(a.ref, { best: Math.max(e.best, a.score), count: e.count + 1 });
  }
  return m;
}

/** Pass marks: a lesson is passed at 80 %, a text understood at 70 %. */
export const LESSON_PASS = 0.8;
export const TEXT_PASS = 0.7;

export type Activity = {
  /** dayKey → cards reviewed + exercises done, over both courses. */
  byDay: Map<string, number>;
  today: number;
  streak: number;
  longest: number;
  /** Whether today already counts towards the streak. */
  todayDone: boolean;
};

/**
 * Daily activity over both courses (live): every review counts 1, every finished lesson, text quiz or test counts
 * its number of items. A day with any activity keeps the streak going.
 */
export function useActivity(): Activity | undefined {
  return useLiveQuery(async () => {
    const since = startOfDay() - 400 * 86_400_000;
    const byDay = new Map<string, number>();
    await db.logs.where("at").aboveOrEqual(since).each((l) => {
      const k = dayKey(l.at);
      byDay.set(k, (byDay.get(k) ?? 0) + 1);
    });
    await db.attempts.where("at").aboveOrEqual(since).each((a) => {
      const k = dayKey(a.at);
      byDay.set(k, (byDay.get(k) ?? 0) + Math.max(1, a.total));
    });
    const todayKey = dayKey(Date.now());
    const todayDone = (byDay.get(todayKey) ?? 0) > 0;
    // Current streak: consecutive active days ending today (or yesterday, if today has nothing yet).
    let streak = 0;
    let t = startOfDay() - (todayDone ? 0 : 86_400_000);
    while ((byDay.get(dayKey(t)) ?? 0) > 0) {
      streak++;
      t = startOfDay(t - 43_200_000);
    }
    let longest = 0;
    let run = 0;
    for (let d = startOfDay(since); d <= Date.now(); d = startOfDay(d + 129_600_000)) {
      run = (byDay.get(dayKey(d)) ?? 0) > 0 ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    return { byDay, today: byDay.get(todayKey) ?? 0, streak, longest, todayDone };
  }, []);
}

export type LevelProgress = {
  level: Level;
  words: { total: number; mastered: number; started: number };
  lessons: { total: number; passed: number };
  texts: { total: number; understood: number };
  /** Mean of the three shares (0-1). */
  overall: number;
};

/** Progress per level: words mastered or known, lessons passed, texts understood. */
export function levelProgress(course: Course, states: Map<string, ReviewState> | undefined, attempts: Attempt[] | undefined): LevelProgress[] {
  const lessons = bestScores(attempts, "lesson");
  const texts = bestScores(attempts, "text");
  return LEVELS.map((level) => {
    const ws = course.words.filter((w) => w.level === level);
    let mastered = 0;
    let started = 0;
    let suspended = 0;
    for (const w of ws) {
      const st: Status = status(states?.get(w.id));
      if (st === "suspended") suspended++;
      else if (st === "mature" || st === "known") mastered++;
      if (st !== "new") started++;
    }
    const ls = course.lessons.filter((l) => l.level === level);
    const ts = course.texts.filter((t) => t.level === level);
    const passed = ls.filter((l) => (lessons.get(l.id)?.best ?? 0) >= LESSON_PASS).length;
    const understood = ts.filter((t) => (texts.get(t.id)?.best ?? 0) >= TEXT_PASS).length;
    const wordsTotal = ws.length - suspended;
    const parts = [wordsTotal ? mastered / wordsTotal : null, ls.length ? passed / ls.length : null, ts.length ? understood / ts.length : null].filter((x): x is number => x !== null);
    return {
      level,
      words: { total: wordsTotal, mastered, started },
      lessons: { total: ls.length, passed },
      texts: { total: ts.length, understood },
      overall: parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0,
    };
  });
}
