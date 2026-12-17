// Small helpers shared by the tools.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CourseId, COURSE_IDS } from "../content/schema.ts";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Stable id of a word: survives re-ranking, so learning progress stays attached. */
export const wordId = (course: CourseId, lemma: string, pos: string) => `${course}:${lemma}:${pos}`;

export const courseDir = (course: CourseId) => path.join(ROOT, "content", "courses", course);
export const sourcesDir = () => path.join(ROOT, "content", "sources");
/** Derived data (lexicon drafts, spelling dictionary); rebuilt with npm run build:lexicon. */
export const buildDir = (course: CourseId) => path.join(ROOT, "content", "build", course);

/** Parses `--key=value` / `--flag` arguments; bare arguments go to `rest`. */
export function parseArgs(argv = process.argv.slice(2)) {
  const flags: Record<string, string> = {};
  const rest: string[] = [];
  for (const a of argv) {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    if (m) flags[m[1]] = m[2] ?? "true";
    else rest.push(a);
  }
  return { flags, rest };
}

export function coursesFromArgs(rest: string[]): CourseId[] {
  if (rest.length === 0) return [...COURSE_IDS];
  return rest.map((r) => CourseId.parse(r));
}

export function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

export function writeJson(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 1) + "\n");
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
