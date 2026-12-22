// Test step: one mock test per level (content/courses/<course>/tests.json), written section by section. A job asks for one
// section of one level: vocabulary and grammar, reading, listening, or production (writing and speaking).

import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { COURSES, TESTS_GUIDE } from "../../content/courses.ts";
import {
  GrammarItem,
  levelTest,
  LEVELS,
  ListeningItem,
  ReadingItem,
  SpeakingTask,
  TEST_SECTIONS,
  WritingTask,
  type CourseId,
  type Level,
  type LevelTest,
  type TestSection,
  type TestsFile,
} from "../../content/schema.ts";
import { courseDir, readJson, writeJson } from "../lib.ts";
import { normalizeText } from "../text.ts";
import type { Issue } from "./check.ts";
import { languageIssues, loadSyllabus, wordsOf } from "./grammar.ts";
import { glossaryIssues, loadTexts, needsGloss } from "./reading.ts";
import { key } from "./wiktionary.ts";

export type TestSpec = { level: Level; section: TestSection };
export const testId = (course: CourseId, level: Level) => `${course}:test:${level.toLowerCase()}`;
export const specId = (course: CourseId, s: TestSpec) => `${testId(course, s.level)}:${s.section}`;

const MODEL: Record<CourseId, string> = {
  ru: "Subtests of the TRKI exams (elementary, basic, first level): vocabulary and grammar, reading, listening, writing, speaking.",
  ro: "Skills tested by the Romanian language certificates (A1-B1): reading, listening, writing and speaking, plus a vocabulary and grammar part.",
};

// ---------- stores ----------

export function loadTests(course: CourseId): TestsFile {
  const file = path.join(courseDir(course), "tests.json");
  if (fs.existsSync(file)) return readJson<TestsFile>(file);
  return { schemaVersion: 1, course, model: MODEL[course], tests: [] };
}

export function saveTests(course: CourseId, tests: TestsFile) {
  tests.model = MODEL[course];
  tests.tests.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  writeJson(path.join(courseDir(course), "tests.json"), tests);
}

const sectionDone = (t: LevelTest | undefined, s: TestSection) => !!t && (s === "production" ? t.writing.length > 0 : t[s].length > 0);

export function pendingSections(course: CourseId): TestSpec[] {
  const tests = loadTests(course).tests;
  return LEVELS.flatMap((level) => TEST_SECTIONS.filter((section) => !sectionDone(tests.find((t) => t.level === level), section)).map((section) => ({ level, section })));
}

export function emptyTest(course: CourseId, level: Level): LevelTest {
  return { id: testId(course, level), course, level, grammar: [], reading: [], listening: [], writing: [], speaking: [] };
}

// ---------- answer format ----------

const noId = <T extends z.ZodObject>(s: T) => s.omit({ id: true } as never);
export const testAnswerSchemas = {
  grammar: z.object({ items: z.array(GrammarItem) }),
  reading: z.object({ items: z.array(noId(ReadingItem)) }),
  listening: z.object({ items: z.array(noId(ListeningItem)) }),
  production: z.object({ writing: z.array(noId(WritingTask)), speaking: z.array(noId(SpeakingTask)) }),
} as const;

const COUNTS = { grammar: [20, 20], reading: [5, 5], listening: [10, 10], writing: [2, 2], speaking: [3, 3] } as const;
const READING_WORDS: Record<Level, [number, number]> = { A1: [25, 70], A2: [55, 125], B1: [90, 200] };

export const testsInstructions = (course: CourseId) =>
  `${TESTS_GUIDE}\n\n## Language rules\n\nThese rules were written for the vocabulary cards; for tests, the rules on stress marks and spelling apply to every target-language word you write.\n\n${COURSES[course].styleGuide}`;

export function testsTask(course: CourseId, s: TestSpec) {
  const lessons = loadSyllabus(course).lessons;
  const max = LEVELS.indexOf(s.level);
  const mine = lessons.filter((l) => l.level === s.level);
  const before = lessons.filter((l) => LEVELS.indexOf(l.level) < max);
  const topics = [...new Set(loadTexts(course).texts.filter((t) => t.level === s.level).map((t) => t.titleEn))];
  const lines = [
    `Write the "${s.section}" section of the ${s.level} test of the ${COURSES[course].name} course (${specId(course, s)}).`,
    ``,
    `Grammar lessons of ${s.level} (test these; ids for "lesson"):`,
    ...mine.map((l) => `- ${l.id}: ${l.title}: ${l.points.map((p) => p.split(":")[0].split(" (")[0]).join("; ")}`),
    ...(before.length ? [``, `Known from earlier levels (may appear): ${before.map((l) => l.title).join("; ")}`] : []),
    ...(max < LEVELS.length - 1 ? [``, `Not yet known (avoid): ${lessons.filter((l) => LEVELS.indexOf(l.level) > max).map((l) => l.title).join("; ")}`] : []),
  ];
  if (topics.length) lines.push(``, `The course's reading texts of this level already cover these situations; choose other ones or other angles: ${topics.join("; ")}.`);
  lines.push(
    ``,
    `Tools (run from the repository root):`,
    `- npm run -s jobs -- vocab ${course} ${s.level} '<text>'   the words above ${s.level} or not in the course.`,
    `- npm run -s jobs -- word ${course} <lemma>   a word card's level, translations and full inflection table.`,
  );
  return lines.join("\n");
}

// ---------- answer → test section ----------

export function toSection(course: CourseId, s: TestSpec, raw: unknown): Partial<LevelTest> {
  const a = JSON.parse(normalizeText(course, JSON.stringify(raw)));
  const p = s.level.toLowerCase();
  const ids = <T,>(items: T[], tag: string) => items.map((x, i) => ({ id: `${course}:${p}:${tag}${String(i + 1).padStart(2, "0")}`, ...x }));
  if (s.section === "grammar") return { grammar: a.items };
  if (s.section === "reading") return { reading: ids(a.items, "r") };
  if (s.section === "listening") return { listening: ids(a.items, "l") };
  return { writing: ids(a.writing, "w"), speaking: ids(a.speaking, "s") };
}

// ---------- checks ----------

const fill = (text: string, option: string) => text.replace("___", option);

/** Checks the sections of a test that are written. */
export function checkTest(course: CourseId, t: LevelTest) {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const parsed = levelTest(course).safeParse(t);
  if (!parsed.success) {
    for (const i of parsed.error.issues.slice(0, 5)) errors.push({ id: t.id, msg: `schema: ${i.path.join(".")}: ${i.message}` });
    return { errors, warnings };
  }
  const level = t.level;
  const lessons = new Map(loadSyllabus(course).lessons.map((l) => [l.id, l]));
  const choice = (id: string, x: { options: string[]; answer: number }, n: [number, number]) => {
    if (x.options.length < n[0] || x.options.length > n[1]) errors.push({ id, msg: `${x.options.length} options (want ${n[0] === n[1] ? n[0] : n.join("-")})` });
    if (x.answer < 0 || x.answer >= x.options.length) errors.push({ id, msg: `answer index ${x.answer} out of range` });
    if (new Set(x.options.map((o) => key(course, o))).size !== x.options.length) errors.push({ id, msg: `options repeat` });
  };
  const lang = (id: string, part: Parameters<typeof languageIssues>[1]) => {
    const r = languageIssues(course, part);
    for (const m of r.errors) errors.push({ id, msg: m });
    for (const m of r.warnings) warnings.push({ id, msg: m });
  };
  const above = (id: string, texts: string[], what: string) => {
    const w = new Set(texts.flatMap((x) => needsGloss(course, x, level, "guess")));
    if (w.size) warnings.push({ id, msg: `${what} uses words above ${level} or outside the course: ${[...w].join(", ")}` });
  };
  const count = (s: keyof typeof COUNTS, n: number) => {
    const [lo, hi] = COUNTS[s];
    if (n && (n < lo || n > hi)) errors.push({ id: t.id, msg: `${s}: ${n} items (want ${lo})` });
  };

  // Vocabulary and grammar
  count("grammar", t.grammar.length);
  t.grammar.forEach((x, i) => {
    const id = `${t.id}:g${i + 1}`;
    if (x.text.split("___").length !== 2) errors.push({ id, msg: `text needs exactly one "___"` });
    choice(id, x, [3, 4]);
    if (x.lesson !== null) {
      const l = lessons.get(x.lesson);
      if (!l) errors.push({ id, msg: `unknown lesson "${x.lesson}"` });
      else if (LEVELS.indexOf(l.level) > LEVELS.indexOf(level)) errors.push({ id, msg: `lesson ${x.lesson} is ${l.level}, above the test's level` });
    }
    lang(id, { sentences: [fill(x.text, x.options[x.answer] ?? "")], mixed: [...x.options, x.explain], english: [x.en] });
    above(id, [fill(x.text, x.options[x.answer] ?? "")], "the sentence");
  });
  if (t.grammar.length) {
    const vocab = t.grammar.filter((x) => x.lesson === null).length;
    if (vocab < 4 || vocab > 8) warnings.push({ id: t.id, msg: `grammar: ${vocab} vocabulary items (want about 6)` });
    const covered = new Set(t.grammar.map((x) => x.lesson).filter(Boolean));
    const missing = [...lessons.values()].filter((l) => l.level === level && !covered.has(l.id)).map((l) => l.id);
    if (missing.length > 4) warnings.push({ id: t.id, msg: `grammar: no item for ${missing.length} lessons of ${level}: ${missing.join(", ")}` });
  }

  // Reading
  count("reading", t.reading.length);
  for (const r of t.reading) {
    const texts = r.paragraphs.map((p) => p.text);
    const n = texts.flatMap(wordsOf).length;
    const [lo, hi] = READING_WORDS[level];
    if (n < lo || n > hi) errors.push({ id: r.id, msg: `${n} words (want ${lo}-${hi} at ${level})` });
    if (r.questions.length < 2 || r.questions.length > 3) errors.push({ id: r.id, msg: `${r.questions.length} questions (want 2-3)` });
    r.questions.forEach((q) => choice(r.id, q, [3, 3]));
    lang(r.id, {
      sentences: [...texts, ...r.questions.map((q) => q.question)],
      mixed: [r.title, ...r.glossary.flatMap((g) => [g.form, g.lemma]), ...r.questions.flatMap((q) => [...q.options, q.explain])],
      english: [...r.paragraphs.map((p) => p.en), ...r.glossary.map((g) => g.en), ...r.questions.map((q) => q.en)],
    });
    // Names are not declared in test items: capitalised words that are no dictionary word count as names.
    const g = glossaryIssues(course, texts, r.glossary, level, "guess", 3);
    for (const m of g.errors) errors.push({ id: r.id, msg: m });
    for (const m of g.warnings) warnings.push({ id: r.id, msg: m });
    const inText = new Set(texts.flatMap(wordsOf).map((w) => key(course, w)));
    const qAbove = new Set(r.questions.flatMap((q) => [q.question, ...q.options]).flatMap((x) => needsGloss(course, x, level, "guess")).filter((w) => !inText.has(key(course, w))));
    if (qAbove.size) warnings.push({ id: r.id, msg: `questions use words above ${level} that are not in the text: ${[...qAbove].join(", ")}` });
  }

  // Listening
  count("listening", t.listening.length);
  for (const x of t.listening) {
    if (x.lines.length < 1 || x.lines.length > 6) errors.push({ id: x.id, msg: `${x.lines.length} lines (want 1-6)` });
    choice(x.id, x, [3, 3]);
    lang(x.id, { sentences: [...x.lines.map((l) => l.text), x.question], mixed: [...x.options, x.explain], english: [...x.lines.map((l) => l.en), x.en] });
    above(x.id, [...x.lines.map((l) => l.text), x.question, ...x.options], "the recording");
  }

  // Writing and speaking
  if (t.writing.length || t.speaking.length) {
    count("writing", t.writing.length);
    count("speaking", t.speaking.length);
  }
  for (const x of [...t.reading, ...t.writing, ...t.speaking]) if (course === "ru" && !/\p{Script=Cyrillic}/u.test(x.title)) errors.push({ id: x.id, msg: `title "${x.title}" is not in Russian` });
  for (const w of t.writing) {
    const n = wordsOf(w.sample).length;
    if (w.minWords >= w.maxWords) errors.push({ id: w.id, msg: `minWords ${w.minWords} >= maxWords ${w.maxWords}` });
    if (n < w.minWords || n > w.maxWords) errors.push({ id: w.id, msg: `model answer has ${n} words (task asks for ${w.minWords}-${w.maxWords})` });
    if (w.checklist.length < 4 || w.checklist.length > 6) errors.push({ id: w.id, msg: `${w.checklist.length} checklist points (want 4-6)` });
    lang(w.id, { sentences: [w.task, w.sample], mixed: [w.title, ...w.checklist], english: [w.taskEn, w.sampleEn] });
    above(w.id, [w.task, w.sample], "the task or model answer");
  }
  for (const s of t.speaking) {
    if (s.questions.length < 3 || s.questions.length > 5) errors.push({ id: s.id, msg: `${s.questions.length} questions (want 3-5)` });
    if (s.phrases.length < 3 || s.phrases.length > 5) errors.push({ id: s.id, msg: `${s.phrases.length} phrases (want 3-5)` });
    if (s.checklist.length < 4 || s.checklist.length > 5) errors.push({ id: s.id, msg: `${s.checklist.length} checklist points (want 4-5)` });
    lang(s.id, {
      sentences: [s.task, s.sample, ...s.questions.map((q) => q.text)],
      mixed: [s.title, ...s.phrases.map((p) => p.text), ...s.checklist],
      english: [s.taskEn, s.sampleEn, ...s.questions.map((q) => q.en), ...s.phrases.map((p) => p.en)],
    });
    above(s.id, [s.task, s.sample, ...s.questions.map((q) => q.text)], "the task or model answer");
  }

  // Sentences repeated within the test
  const seen = new Map<string, number>();
  const all = [...t.grammar.map((x) => fill(x.text, x.options[x.answer] ?? "")), ...t.listening.flatMap((x) => x.lines.map((l) => l.text))];
  for (const s of all) seen.set(key(course, s), (seen.get(key(course, s)) ?? 0) + 1);
  for (const [s, n] of seen) if (n > 1) warnings.push({ id: t.id, msg: `sentence used ${n} times: "${s}"` });
  return { errors, warnings };
}
