// Reading step: the plan (content/courses/<course>/reading-plan.json), what a worker is asked for one text, the answer
// format, and the checks. Workers write the text, its translation, a glossary and comprehension questions; the links from
// the text's words to the course's word cards are computed when the text is merged.

import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { READING_GUIDE } from "../../content/courses.ts";
import { LANGUAGES } from "../../content/languages/index.ts";
import {
  GlossEntry,
  LEVELS,
  readingText,
  TextQuestion,
  TextSentence,
  type CourseId,
  type Level,
  type PlannedText,
  type ReadingPlan,
  type ReadingText,
  type TextsFile,
} from "../../content/schema.ts";
import { courseDir, readJson, writeJson } from "../lib.ts";
import { normalizeText } from "../text.ts";
import type { Issue } from "./check.ts";
import { languageIssues, lemmasOf, loadSyllabus, wordParts, wordsAbove, wordsOf } from "./grammar.ts";
import { key } from "./wiktionary.ts";
import { loadWords } from "./words.ts";

// ---------- stores ----------

export const loadPlan = (course: CourseId) => readJson<ReadingPlan>(path.join(courseDir(course), "reading-plan.json"));

export function loadTexts(course: CourseId): TextsFile {
  const file = path.join(courseDir(course), "texts.json");
  if (fs.existsSync(file)) return readJson<TextsFile>(file);
  return { schemaVersion: 1, course, planSource: loadPlan(course).source, texts: [] };
}

export function saveTexts(course: CourseId, texts: TextsFile) {
  const plan = loadPlan(course).texts;
  texts.planSource = loadPlan(course).source;
  for (const t of texts.texts) t.order = plan.findIndex((p) => p.id === t.id) + 1 || t.order;
  texts.texts.sort((a, b) => a.order - b.order);
  writeJson(path.join(courseDir(course), "texts.json"), texts);
}

export function pendingTexts(course: CourseId): PlannedText[] {
  const done = new Set(loadTexts(course).texts.map((t) => t.id));
  return loadPlan(course).texts.filter((t) => !done.has(t.id));
}

// ---------- level rules ----------

/** Words per text and the most glossary entries, per level. */
const LENGTH: Record<Level, { words: [number, number]; sentences: [number, number]; glossary: number }> = {
  A1: { words: [60, 130], sentences: [8, 16], glossary: 6 },
  A2: { words: [110, 200], sentences: [9, 18], glossary: 9 },
  B1: { words: [170, 280], sentences: [9, 20], glossary: 14 },
};

// ---------- answer format ----------

export const readingAnswerSchema = z.object({
  title: z.string().describe("Title in the target language"),
  titleEn: z.string(),
  names: z.array(z.string()).describe("Every name of a person, place or organisation in the text, as written there"),
  sentences: z.array(TextSentence),
  glossary: z.array(GlossEntry),
  questions: z.array(TextQuestion),
});
type ReadingAnswer = z.infer<typeof readingAnswerSchema>;

export const readingInstructions = (course: CourseId) =>
  `${READING_GUIDE}\n\n## Language rules\n\nThese rules were written for the vocabulary cards; for texts, the rules on stress marks and spelling apply to every target-language word you write: sentences, speakers, names, title, glossary, questions and options.\n\n${LANGUAGES[course].styleGuide}`;

export function readingTask(course: CourseId, t: PlannedText) {
  const lessons = loadSyllabus(course).lessons;
  const max = LEVELS.indexOf(t.level);
  const title = (id: string) => lessons.find((l) => l.id === id)?.title ?? id;
  const len = LENGTH[t.level];
  return [
    `Write the reading text ${t.id}: level ${t.level}, kind "${t.kind}", topic "${t.topic}", working title "${t.title}".`,
    ``,
    `Brief: ${t.brief}`,
    ``,
    `Length: ${len.words[0]}-${len.words[1]} words in ${len.sentences[0]}-${len.sentences[1]} sentences; at most ${len.glossary} glossary entries.`,
    ``,
    `Practise the grammar of these lessons (use their forms naturally, several times):`,
    ...t.grammar.map((id) => `- ${title(id)} (${id})`),
    ``,
    `Grammar the learner knows (lessons at or below ${t.level}):`,
    `- ${lessons.filter((l) => LEVELS.indexOf(l.level) <= max).map((l) => l.title).join("; ")}`,
    ...(max < LEVELS.length - 1 ? [``, `Not yet known (avoid, or keep inside a glossed fixed phrase):`, `- ${lessons.filter((l) => LEVELS.indexOf(l.level) > max).map((l) => l.title).join("; ")}`] : []),
    ``,
    `Tools (run from the repository root):`,
    `- npm run -s jobs -- vocab ${course} ${t.level} '<sentence or text>'   the words above ${t.level} or not in the course (these need a gloss, or a simpler word).`,
    `- npm run -s jobs -- word ${course} <lemma>   a word card's level, translations and full inflection table.`,
  ].join("\n");
}

// ---------- answer → text ----------

const cardIndex = new Map<CourseId, Map<string, string[]>>();
/** Ids of the word cards a written form can belong to, easiest level first. */
export function cardsOf(course: CourseId, form: string): string[] {
  if (!cardIndex.has(course)) {
    const m = new Map<string, string[]>();
    const entries = [...loadWords(course).entries].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.rank - b.rank);
    for (const e of entries) {
      const k = `${key(course, e.lemma)}|${e.pos}`;
      m.set(k, [...(m.get(k) ?? []), e.id]);
    }
    cardIndex.set(course, m);
  }
  const m = cardIndex.get(course)!;
  // A form that is itself a card's lemma links only there (мой is мой, not the imperative of мыть; в is not an
  // abbreviation of восто́к); otherwise to every card whose table has the form.
  const own = [...m].filter(([k]) => k.startsWith(`${key(course, form)}|`)).flatMap(([, v]) => v);
  if (own.length) return own;
  return [...new Set(lemmasOf(course, form).flatMap((l) => m.get(`${key(course, l.split("|")[0])}|${l.split("|")[1]}`) ?? []))];
}

/** Written form → card ids; a Romanian clitic cluster (mi-am, într-un) links to the cards of its parts. */
export function buildLinks(course: CourseId, sentences: string[]): Record<string, string[]> {
  const links: Record<string, string[]> = {};
  for (const s of sentences) {
    for (const w of wordsOf(s)) {
      const k = key(course, w);
      if (k in links) continue;
      const ids = [...new Set(wordParts(course, w).flatMap((p) => cardsOf(course, p)))];
      if (ids.length) links[k] = ids;
    }
  }
  return Object.fromEntries(Object.entries(links).sort(([a], [b]) => a.localeCompare(b)));
}

export function toText(course: CourseId, spec: PlannedText, raw: ReadingAnswer): ReadingText {
  const a = JSON.parse(normalizeText(course, JSON.stringify(raw))) as ReadingAnswer;
  return {
    id: spec.id,
    course,
    level: spec.level,
    order: loadPlan(course).texts.findIndex((p) => p.id === spec.id) + 1,
    kind: spec.kind,
    topic: spec.topic,
    title: a.title,
    titleEn: a.titleEn,
    grammar: spec.grammar,
    names: a.names,
    sentences: a.sentences,
    glossary: a.glossary,
    questions: a.questions,
    links: buildLinks(course, a.sentences.map((s) => s.text)),
  };
}

// ---------- checks ----------

/** Words of target-language text that need a gloss: above `level` or outside the course, names excepted. */
export function needsGloss(course: CourseId, text: string, level: Level, names: string[] | "guess"): string[] {
  // Without a names list (test items), a capitalised word that is no form of any dictionary lemma counts as a name.
  const isName =
    names === "guess"
      ? (w: string) => w[0] !== w[0].toLowerCase() && lemmasOf(course, w).length === 0
      : ((keys) => (w: string) => keys.has(key(course, w)))(new Set(names.flatMap((n) => wordsOf(n)).map((w) => key(course, w))));
  return wordsAbove(course, text, level).filter((w) => !isName(w));
}

/** Glossary coverage and size for a text; shared with the test's reading items. */
export function glossaryIssues(course: CourseId, texts: string[], glossary: { form: string; lemma: string }[], level: Level, names: string[] | "guess", max: number, title = "") {
  const errors: string[] = [];
  const warnings: string[] = [];
  const glossed = new Set(glossary.flatMap((g) => [key(course, g.form), ...wordsOf(g.form).map((w) => key(course, w))]));
  const all = [title, ...texts].join(" ");
  const titleMissing = needsGloss(course, title, level, names).filter((w) => !glossed.has(key(course, w)));
  if (titleMissing.length) warnings.push(`words of the title or speaker labels above ${level} without a glossary entry: ${titleMissing.join(", ")}`);
  const missing = new Set(texts.flatMap((t) => needsGloss(course, t, level, names)).filter((w) => !glossed.has(key(course, w))));
  if (missing.size) errors.push(`words above ${level} or not in the course, without a glossary entry (gloss them or use a known word): ${[...missing].join(", ")}`);
  const present = new Set(wordsOf(all).map((w) => key(course, w)));
  const allKey = key(course, all);
  for (const g of glossary) if (!present.has(key(course, g.form)) && !allKey.includes(key(course, g.form))) errors.push(`glossary form "${g.form}" does not occur in the text`);
  // Several forms of one word (ciorbă, ciorba) count once.
  const lemmas = new Set(glossary.map((g) => key(course, g.lemma)));
  if (lemmas.size > max) warnings.push(`${lemmas.size} glossed words (want at most ${max}); replace some with known words`);
  return { errors, warnings };
}

export function checkText(course: CourseId, t: ReadingText) {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const err = (msg: string) => errors.push({ id: t.id, msg });
  const warn = (msg: string) => warnings.push({ id: t.id, msg });

  const parsed = readingText(course).safeParse(t);
  if (!parsed.success) {
    for (const i of parsed.error.issues.slice(0, 5)) err(`schema: ${i.path.join(".")}: ${i.message}`);
    return { errors, warnings };
  }

  // Structure
  const len = LENGTH[t.level];
  const text = t.sentences.map((s) => s.text);
  const words = text.flatMap(wordsOf).length;
  if (words < len.words[0] || words > len.words[1]) err(`${words} words (want ${len.words[0]}-${len.words[1]} at ${t.level})`);
  if (t.sentences.length < len.sentences[0] || t.sentences.length > len.sentences[1]) warn(`${t.sentences.length} sentences (want ${len.sentences[0]}-${len.sentences[1]})`);
  if (!t.sentences[0]?.para) err(`the first sentence must start a paragraph ("para": true)`);
  const dialogue = t.kind === "dialogue";
  t.sentences.forEach((s, i) => {
    if (dialogue && !s.speaker) err(`sentence ${i + 1}: a dialogue needs a speaker on every sentence`);
    if (!dialogue && s.speaker) err(`sentence ${i + 1}: speaker only in dialogues`);
  });
  if (t.questions.length < 3 || t.questions.length > 5) err(`${t.questions.length} questions (want 3-5)`);
  t.questions.forEach((q, i) => {
    const n = `question ${i + 1}`;
    if (q.options.length !== 3) err(`${n}: ${q.options.length} options (want 3)`);
    if (q.answer < 0 || q.answer >= q.options.length) err(`${n}: answer index ${q.answer} out of range`);
    if (new Set(q.options.map((o) => key(course, o))).size !== q.options.length) err(`${n}: options repeat`);
  });
  const answers = t.questions.map((q) => q.answer);
  if (answers.length > 2 && new Set(answers).size === 1) warn(`every question has answer ${answers[0]}; the app shuffles, but vary it anyway`);

  // Language
  const lang = languageIssues(course, {
    sentences: [...text, ...t.questions.map((q) => q.question)],
    mixed: [t.title, ...t.names, ...t.sentences.map((s) => s.speaker ?? ""), ...t.glossary.flatMap((g) => [g.form, g.lemma]), ...t.questions.flatMap((q) => q.options)],
    english: [t.titleEn, ...t.sentences.map((s) => s.en), ...t.glossary.map((g) => g.en), ...t.questions.flatMap((q) => [q.en, q.explain])],
  });
  lang.errors.forEach(err);
  lang.warnings.forEach(warn);

  // Vocabulary: everything above the level is glossed, and questions use known words or the text's own.
  // The title and speaker labels are shown too; hard words there are a warning (gloss them like words of the text).
  const labels = [t.title, ...new Set(t.sentences.map((s) => s.speaker ?? ""))].join(". ");
  const g = glossaryIssues(course, text, t.glossary, t.level, t.names, len.glossary, labels);
  g.errors.forEach(err);
  g.warnings.forEach(warn);
  const inText = new Set(text.flatMap(wordsOf).map((w) => key(course, w)));
  const qAbove = new Set(t.questions.flatMap((q) => [q.question, ...q.options]).flatMap((x) => needsGloss(course, x, t.level, t.names)).filter((w) => !inText.has(key(course, w))));
  if (qAbove.size) warn(`questions use words above ${t.level} that are not in the text: ${[...qAbove].join(", ")}`);
  return { errors, warnings };
}
