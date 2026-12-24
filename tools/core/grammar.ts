// Grammar step: the syllabus, what a worker is asked for one lesson, the answer format, and the checks.
// The syllabus comes from the official level descriptions (content/courses/<course>/grammar-syllabus.json);
// workers write the explanations and exercises, taking example sentences from Tatoeba where they can.

import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { GRAMMAR_GUIDE, SOURCES } from "../../content/courses.ts";
import { LANGUAGES } from "../../content/languages/index.ts";
import {
  Exercise,
  FormDrill,
  grammarLesson,
  LessonTable,
  LEVELS,
  type CourseId,
  type GrammarFile,
  type GrammarLesson,
  type Level,
  type Syllabus,
  type SyllabusLesson,
  type WordEntry,
} from "../../content/schema.ts";
import { buildDir, courseDir, readJson, writeJson } from "../lib.ts";
import { TOOLS } from "../languages/index.ts";
import { mixedScriptWords, normalizeText } from "../text.ts";
import { checkContext, dictionaryIssues, formStrings, type Issue } from "./check.ts";
import { key } from "./wiktionary.ts";
import { loadWords } from "./words.ts";

// ---------- stores ----------

export const loadSyllabus = (course: CourseId) => readJson<Syllabus>(path.join(courseDir(course), "grammar-syllabus.json"));

export function loadGrammar(course: CourseId): GrammarFile {
  const file = path.join(courseDir(course), "grammar.json");
  if (fs.existsSync(file)) return readJson<GrammarFile>(file);
  return { schemaVersion: 1, course, syllabusSource: loadSyllabus(course).source, sources: [SOURCES[2]], lessons: [] };
}

export function saveGrammar(course: CourseId, grammar: GrammarFile) {
  const syllabus = loadSyllabus(course);
  grammar.syllabusSource = syllabus.source;
  // The syllabus decides the order, so reordering it and saving again renumbers the lessons.
  for (const l of grammar.lessons) l.order = syllabus.lessons.findIndex((s) => s.id === l.id) + 1 || l.order;
  grammar.lessons.sort((a, b) => a.order - b.order);
  writeJson(path.join(courseDir(course), "grammar.json"), grammar);
}

/** Syllabus lessons without a written lesson, in syllabus order. */
export function pendingLessons(course: CourseId): SyllabusLesson[] {
  const done = new Set(loadGrammar(course).lessons.map((l) => l.id));
  return loadSyllabus(course).lessons.filter((l) => !done.has(l.id));
}

// ---------- Tatoeba sentences and vocabulary levels (content/build/<course>/sentences.tsv, lemmas.tsv) ----------

type Sentence = { id: number; text: string; en: string };
const sentenceCache = new Map<CourseId, Sentence[]>();
export function sentences(course: CourseId): Sentence[] {
  if (!sentenceCache.has(course)) {
    const file = path.join(buildDir(course), "sentences.tsv");
    if (!fs.existsSync(file)) throw new Error(`Missing ${file}; run npm run build:lexicon`);
    const list = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => {
      const [id, text, en] = l.split("\t");
      return { id: Number(id), text, en };
    });
    sentenceCache.set(course, list);
  }
  return sentenceCache.get(course)!;
}

const lemmaCache = new Map<CourseId, Map<string, string[]>>();
const cardLemmas = new Map<CourseId, Set<string>>();
/** Lemmas ("lemma|pos", kept lemmas only) a written form can belong to. */
export function lemmasOf(course: CourseId, form: string): string[] {
  if (!lemmaCache.has(course)) {
    const map = new Map<string, string[]>();
    for (const line of fs.readFileSync(path.join(buildDir(course), "lemmas.tsv"), "utf8").split("\n")) {
      const [f, lemmas] = line.split("\t");
      if (lemmas) map.set(f, lemmas.split(";"));
    }
    const entries = loadWords(course).entries;
    // A card filed under another part of speech than Wiktionary's (Turkish değil: noun → particle) takes over the
    // forms Wiktionary gives that lemma.
    const cards = new Set(entries.map((e) => `${e.lemma}|${e.pos}`));
    const cardsOf = new Map<string, string[]>();
    for (const e of entries) cardsOf.set(e.lemma, [...(cardsOf.get(e.lemma) ?? []), `${e.lemma}|${e.pos}`]);
    for (const [f, ls] of map) {
      const extra = ls.filter((l) => !cards.has(l)).flatMap((l) => cardsOf.get(l.split("|")[0]) ?? []);
      if (extra.length) map.set(f, [...new Set([...ls, ...extra])]);
    }
    // The word cards' own tables, too: lemmas.tsv only has the forms seen in the frequency list (joia, vacanța are not).
    for (const e of entries) {
      // A multi-word card (kabul etmek, hafta sonu) does not claim the forms of its last word: they belong to that word's card.
      if (e.lemma.includes(" ")) continue;
      const l = `${e.lemma}|${e.pos}`;
      const extra = [...(TOOLS[course].impliedForms?.(e.forms) ?? []), ...(TOOLS[course].extraForms?.[e.lemma] ?? [])];
      for (const f of [e.lemma, ...formStrings(e.forms), ...extra]) {
        const last = f.split(" ").pop()!;
        const k = key(course, last);
        if (!/^[\p{L}-]+$/u.test(k)) continue;
        const have = map.get(k) ?? [];
        if (!have.includes(l)) map.set(k, [...have, l]);
      }
    }
    // Ordinals are forms of the number's card.
    for (const [n, forms] of Object.entries(TOOLS[course].ordinals ?? {}))
      for (const f of forms) {
        const l = `${n}|num`;
        map.set(f, [...(map.get(f) ?? []).filter((x) => x !== l), l]);
      }
    lemmaCache.set(course, map);
  }
  const map = lemmaCache.get(course)!;
  if (!cardLemmas.has(course)) cardLemmas.set(course, new Set(loadWords(course).entries.map((e) => `${e.lemma}|${e.pos}`)));
  const withCard = cardLemmas.get(course)!;
  const direct = map.get(key(course, form));
  if (direct?.some((l) => withCard.has(l)) || (direct && !TOOLS[course].stems)) return direct;
  // A form no table lists, or one whose lemmas have no card (yemeden: the noun yeme "eating" has none): the lemmas of
  // the longest known word it is built from, preferring one with a card (yapmadan → yapma → yapmak).
  let first: string[] | null = direct ?? null;
  for (const s of TOOLS[course].stems?.(form) ?? []) {
    const hit = map.get(s);
    if (!hit) continue;
    if (hit.some((l) => withCard.has(l))) return hit;
    first ??= hit;
  }
  return first ?? [];
}

const levelCache = new Map<CourseId, Map<string, Level>>();
/** Level of the easiest course word a written form can belong to; null if it belongs to none. */
export function vocabularyLevel(course: CourseId, form: string): Level | null {
  if (!levelCache.has(course)) {
    const byLemma = new Map<string, Level>();
    for (const e of loadWords(course).entries) byLemma.set(`${key(course, e.lemma)}|${e.pos}`, e.level);
    levelCache.set(course, byLemma);
  }
  const byLemma = levelCache.get(course)!;
  const levels = lemmasOf(course, form).map((l) => byLemma.get(`${key(course, l.split("|")[0])}|${l.split("|")[1]}`)).filter((l): l is Level => !!l);
  return levels.sort()[0] ?? null;
}

/**
 * The parts of a written word that have their own word cards: a hyphenated clitic cluster (Romanian l-am, spune-mi,
 * într-un) counts by its parts; a hyphenated word that is a word of its own (e-mail) stays whole.
 */
export function wordParts(course: CourseId, w: string): string[] {
  const parts = TOOLS[course].cliticParts;
  if (!parts || !w.includes("-") || lemmasOf(course, w).length) return [w];
  return parts(w);
}

/** Words of a text; a suffix after an apostrophe belongs to the name before it (Turkish Tom'un, Kabataş'ta). */
export const wordsOf = (text: string) => text.replace(/(?<=\p{L})['’]\p{L}+/gu, "").match(/[\p{L}́]+(?:-[\p{L}́]+)*/gu) ?? [];

/** Words of a sentence above `level` or not in the course at all (names, i.e. capitalised words inside the sentence, excepted). */
export function wordsAbove(course: CourseId, text: string, level: Level): string[] {
  const max = LEVELS.indexOf(level);
  const out: string[] = [];
  const words = wordsOf(text);
  const covered = phraseWords(course, words, max);
  words.forEach((w, i) => {
    if (covered.has(i)) return;
    if (i > 0 && w[0] !== w[0].toLowerCase()) return;
    for (const p of wordParts(course, w)) {
      const l = vocabularyLevel(course, p);
      if (l === null ? !TOOLS[course].clitic?.(p) : LEVELS.indexOf(l) > max) out.push(p);
    }
  });
  return out;
}

const phraseCache = new Map<CourseId, { words: string[]; level: Level }[]>();
/**
 * Positions of words that belong to a multi-word card at or below the level (hafta sonu, kabul etmek): its first
 * words as written, its last word in any form (hafta sonunda, kabul ediyorum).
 */
function phraseWords(course: CourseId, words: string[], max: number): Set<number> {
  if (!phraseCache.has(course))
    phraseCache.set(course, loadWords(course).entries.filter((e) => e.lemma.includes(" ")).map((e) => ({ words: key(course, e.lemma).split(" "), level: e.level })));
  const out = new Set<number>();
  const keys = words.map((w) => key(course, w));
  for (const p of phraseCache.get(course)!) {
    if (LEVELS.indexOf(p.level) > max) continue;
    const last = p.words.at(-1)!;
    for (let i = 0; i + p.words.length <= keys.length; i++) {
      if (!p.words.slice(0, -1).every((w, j) => keys[i + j] === w)) continue;
      const t = keys[i + p.words.length - 1];
      if (t === last || t.startsWith(last) || lemmasOf(course, t).some((l) => key(course, l.split("|")[0]) === last)) p.words.forEach((_, j) => out.add(i + j));
    }
  }
  return out;
}

/** Example sentences already used by word cards and lessons, by sentence key. */
function usedSentences(course: CourseId): Set<string> {
  const used = new Set<string>();
  for (const e of loadWords(course).entries) for (const x of e.examples) used.add(key(course, x.text));
  for (const l of loadGrammar(course).lessons) for (const s of l.sections) for (const x of s.examples) used.add(key(course, x.text));
  return used;
}

/**
 * Tatoeba sentences whose text (lower case, without stress, Russian ё as е) matches `pattern` (\b and \w work for
 * all letters), easiest vocabulary first.
 * Each result lists the words above `level`; sentences already used in the course come last.
 */
export function searchSentences(course: CourseId, pattern: string, level: Level, limit: number) {
  // JavaScript's \b and \w only know ASCII letters; make them work for Cyrillic and ă â î ș ț.
  const unicode = pattern.replaceAll("\\b", "(?:(?<!\\p{L})(?=\\p{L})|(?<=\\p{L})(?!\\p{L}))").replaceAll("\\w", "\\p{L}");
  const re = new RegExp(unicode, "u");
  const used = usedSentences(course);
  const hits = sentences(course)
    .filter((s) => re.test(key(course, s.text)))
    .map((s) => ({ ...s, above: wordsAbove(course, s.text, level), used: used.has(key(course, s.text)), n: wordsOf(s.text).length }));
  hits.sort((a, b) => Number(a.used) - Number(b.used) || a.above.length - b.above.length || Math.abs(a.n - 7) - Math.abs(b.n - 7) || a.id - b.id);
  return { total: hits.length, hits: hits.slice(0, limit) };
}

// ---------- answer format ----------

const AnswerExample = z.object({
  tatoeba: z.number().nullable().describe("Id of the Tatoeba sentence used, or null for your own sentence"),
  text: z.string(),
  en: z.string(),
});

export const grammarAnswerSchema = z.object({
  title: z.string(),
  goal: z.string().describe('One sentence: "After this lesson you can …"'),
  sections: z.array(
    z.object({
      heading: z.string(),
      body: z.string().describe("English explanation, Markdown subset"),
      table: LessonTable.nullable(),
      examples: z.array(AnswerExample),
    }),
  ),
  summary: z.array(z.string()),
  exercises: z.array(Exercise),
  drills: z.array(FormDrill),
});
type GrammarAnswer = z.infer<typeof grammarAnswerSchema>;

// ---------- instructions and task ----------

export function grammarInstructions(course: CourseId) {
  const drills = Object.entries(TOOLS[course].drillForms).map(([pos, paths]) => `- ${pos}: ${paths}`).join("\n");
  return `${GRAMMAR_GUIDE}\n\nForm paths a drill may use in this course:\n${drills}\n\n## Language rules\n\nThese rules were written for the vocabulary cards; for lessons, the rules on stress marks and spelling apply to every target-language word you write, including those inside English text, tables, hints, answers and options.\n\n${LANGUAGES[course].styleGuide}`;
}

export function grammarTask(course: CourseId, lesson: SyllabusLesson) {
  const all = loadSyllabus(course).lessons;
  const i = all.findIndex((l) => l.id === lesson.id);
  const line = (l: SyllabusLesson) => `- ${l.level} ${l.title}: ${l.points.map((p) => p.split(":")[0].split(" (")[0]).join("; ")}`;
  return [
    `Write the grammar lesson "${lesson.title}" (${lesson.id}), level ${lesson.level}, lesson ${i + 1} of ${all.length} in the ${LANGUAGES[course].name} course.`,
    ``,
    `Cover these points (from the ${LANGUAGES[course].official.syllabus}), in an order that suits teaching:`,
    ...lesson.points.map((p) => `- ${p}`),
    ``,
    `Earlier lessons (the learner knows these; refer back briefly instead of re-explaining):`,
    ...(i ? all.slice(0, i).map(line) : ["- none: this is the first lesson"]),
    ``,
    `Later lessons (do not teach these here; if you must use one, keep it in a fixed phrase and say it comes later):`,
    ...(i < all.length - 1 ? all.slice(i + 1).map((l) => `- ${l.level} ${l.title}`) : ["- none"]),
    ``,
    `Tools (run from the repository root):`,
    `- npm run -s jobs -- sentences ${course} '<regex>' --level=${lesson.level}   Tatoeba sentences matching the pattern, easiest first, with the words above ${lesson.level}. The pattern is matched against the lower-case text${TOOLS[course].searchNote}.`,
    `- npm run -s jobs -- word ${course} <lemma>   a word card's level, translations and full inflection table.`,
  ].join("\n");
}

// ---------- answer → lesson ----------

/**
 * Letters only, no accents, lower case: Tatoeba text with added stress marks or fixed diacritics still matches.
 * Turkish fixes go further: dotless ı for i, and the apostrophe before a name's suffix (Istanbulda → İstanbul'da).
 */
export const loose = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ş", "s").replaceAll("ţ", "t").replaceAll("ı", "i").replace(/['’]/g, "");

export function toLesson(course: CourseId, spec: SyllabusLesson, raw: GrammarAnswer): { lesson: GrammarLesson; errors: Issue[] } {
  const a = JSON.parse(normalizeText(course, JSON.stringify(raw))) as GrammarAnswer;
  const errors: Issue[] = [];
  const byId = new Map(sentences(course).map((s) => [s.id, s]));
  const order = loadSyllabus(course).lessons.findIndex((l) => l.id === spec.id) + 1;
  const lesson: GrammarLesson = {
    id: spec.id,
    course,
    level: spec.level,
    order,
    title: a.title,
    goal: a.goal,
    sections: a.sections.map((s) => ({
      heading: s.heading,
      body: s.body,
      table: s.table,
      examples: s.examples.map((x) => {
        if (x.tatoeba === null) return { text: x.text, en: x.en, source: null };
        const t = byId.get(x.tatoeba);
        if (!t) errors.push({ id: spec.id, msg: `example ${x.tatoeba} is not a Tatoeba sentence with an English translation` });
        else if (loose(t.text) !== loose(x.text)) errors.push({ id: spec.id, msg: `example ${x.tatoeba} differs from the Tatoeba sentence; copy it exactly (only stress marks/diacritics may change) or set tatoeba to null: "${t.text}"` });
        return { text: x.text, en: x.en, source: `tatoeba:${x.tatoeba}` };
      }),
    })),
    summary: a.summary,
    exercises: a.exercises,
    drills: a.drills,
  };
  return { lesson, errors };
}

// ---------- checks ----------

/** The full sentences of an exercise: the gap filled with each accepted answer. */
export function exerciseSentences(x: GrammarLesson["exercises"][number]): string[] {
  const fill = (s: string) => x.text.replace("___", s);
  return x.kind === "gap" ? [x.answer, ...x.accept].map(fill) : [fill(x.options[x.answer] ?? "")];
}

function valueAt(forms: unknown, p: string): unknown {
  return p.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), forms);
}

/**
 * The language rules for target-language text: full sentences, text mixing English and target-language words (tables,
 * hints, options) and English translations. Russian: stress marks checked against Wiktionary; Romanian: spelling.
 */
export function languageIssues(course: CourseId, t: { sentences: string[]; mixed: string[]; english: string[] }) {
  const errors: string[] = [];
  const warnings: string[] = [];
  // Names (Iași, Пу́шкин) and target-language words in italics may appear in English text.
  const plainEnglish = (e: string) => e.replace(/\*[^*]+\*/g, "").replace(/\p{Lu}[\p{L}\p{M}-]*/gu, "");
  for (const e of t.english) if (LANGUAGES[course].hasOwnLetters(plainEnglish(e))) warnings.push(`English translation contains ${course} letters: "${e}"`);
  for (const x of [...t.sentences, ...t.mixed]) for (const w of mixedScriptWords(x)) errors.push(`Latin letters inside Cyrillic word "${w}"`);
  TOOLS[course].textIssues(t, { ...checkContext(course), errors, warnings });
  const unknown = new Set(t.sentences.flatMap((x) => dictionaryIssues(course, x).unknown));
  if (unknown.size) warnings.push(`words not in Wiktionary (typo? ${TOOLS[course].typoHint}): ${[...unknown].join(", ")}`);
  return { errors, warnings };
}

export function checkLesson(course: CourseId, l: GrammarLesson, others: GrammarLesson[] = []) {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const err = (msg: string) => errors.push({ id: l.id, msg });
  const warn = (msg: string) => warnings.push({ id: l.id, msg });

  const parsed = grammarLesson(course).safeParse(l);
  if (!parsed.success) {
    for (const i of parsed.error.issues.slice(0, 5)) err(`schema: ${i.path.join(".")}: ${i.message}`);
    return { errors, warnings };
  }

  // Structure
  const examples = l.sections.flatMap((s) => s.examples);
  if (l.sections.length < 3 || l.sections.length > 6) err(`${l.sections.length} sections (want 3-6)`);
  if (examples.length < 4) err(`${examples.length} examples in all (want at least 4)`);
  if (l.summary.length < 3 || l.summary.length > 6) err(`${l.summary.length} summary points (want 3-6)`);
  if (l.exercises.length < 10 || l.exercises.length > 12) err(`${l.exercises.length} exercises (want 10-12)`);
  if (l.drills.length > 3) err(`${l.drills.length} drills (want 0-3)`);
  for (const s of l.sections) {
    if (s.body.trim().length < 40) err(`section "${s.heading}": body too short`);
    if (s.body.length > 1500) warn(`section "${s.heading}": body is ${s.body.length} characters; keep explanations short`);
    if (s.examples.length > 6) warn(`section "${s.heading}": ${s.examples.length} examples`);
    if (s.table) s.table.rows.forEach((r, i) => r.length !== s.table!.head.length && err(`section "${s.heading}": table row ${i + 1} has ${r.length} cells, head has ${s.table!.head.length}`));
  }

  // Exercises
  l.exercises.forEach((x, i) => {
    const n = `exercise ${i + 1}`;
    if (x.text.split("___").length !== 2) err(`${n}: text needs exactly one "___"`);
    if (x.kind === "gap") {
      if (!x.answer.trim() || x.answer.includes("___")) err(`${n}: empty answer`);
      // A one-word answer to a one-word hint should be a form of that word (Wiktionary's tables, kept lemmas only).
      const single = (t: string) => /^[\p{L}́-]+$/u.test(t);
      const hint = x.hint && (TOOLS[course].hintWord?.(x.hint) ?? x.hint);
      if (hint && single(hint) && single(x.answer) && lemmasOf(course, hint).length) {
        const hintLemmas = lemmasOf(course, hint).filter((h) => key(course, h.split("|")[0]) === key(course, hint));
        const answerLemmas = new Set(lemmasOf(course, x.answer));
        if (hintLemmas.length && !hintLemmas.some((h) => answerLemmas.has(h))) warn(`${n}: Wiktionary does not list "${x.answer}" as a form of "${hint}"`);
      }
    } else {
      if (x.options.length < 2 || x.options.length > 4) err(`${n}: ${x.options.length} options (want 2-4)`);
      if (x.answer < 0 || x.answer >= x.options.length) err(`${n}: answer index ${x.answer} out of range`);
      if (new Set(x.options.map((o) => key(course, o))).size !== x.options.length) err(`${n}: options repeat`);
    }
  });
  if (l.exercises.filter((x) => x.kind === "gap").length < 4) warn(`only ${l.exercises.filter((x) => x.kind === "gap").length} gap exercises; gaps train recall better than choices`);

  // Target-language text
  const sentencesTarget = [...examples.map((x) => x.text), ...l.exercises.flatMap(exerciseSentences)];
  const mixed = [
    l.title, l.goal, ...l.summary,
    ...l.sections.flatMap((s) => [s.heading, s.body, s.table?.caption ?? "", ...(s.table?.head ?? []), ...(s.table?.rows.flat() ?? [])]),
    ...l.exercises.flatMap((x) => [x.explain, ...(x.kind === "gap" ? [x.hint ?? ""] : x.options)]),
    ...l.drills.flatMap((d) => [d.prompt, d.frame ?? ""]),
  ];
  const english = [...examples.map((x) => x.en), ...l.exercises.map((x) => x.en)];
  const lang = languageIssues(course, { sentences: sentencesTarget, mixed, english });
  lang.errors.forEach(err);
  lang.warnings.forEach(warn);
  const above = new Set(sentencesTarget.flatMap((t) => wordsAbove(course, t, l.level)));
  if (above.size > Math.max(3, sentencesTarget.length / 4)) warn(`many words above ${l.level} or outside the course; prefer known words: ${[...above].join(", ")}`);

  // Duplicate sentences
  const mine = new Map<string, number>();
  for (const t of sentencesTarget) mine.set(key(course, t), (mine.get(key(course, t)) ?? 0) + 1);
  for (const [t, n] of mine) if (n > 1) warn(`sentence used ${n} times in the lesson: "${t}"`);
  const elsewhere = new Map<string, string>();
  for (const o of others) if (o.id !== l.id) for (const s of o.sections) for (const x of s.examples) elsewhere.set(key(course, x.text), o.id);
  for (const x of examples) if (elsewhere.has(key(course, x.text))) warn(`example also used in ${elsewhere.get(key(course, x.text))}: "${x.text}"`);

  // Drills: the form must exist in enough word cards at or below the lesson's level.
  const words = loadWords(course).entries as WordEntry[];
  const max = LEVELS.indexOf(l.level);
  for (const d of l.drills) {
    if (d.frame !== null && d.frame.split("___").length !== 2) err(`drill "${d.form}": frame needs exactly one "___"`);
    const kind = `${course}-${d.pos}`;
    const fits = words.filter(
      (e) =>
        e.forms.kind === kind &&
        LEVELS.indexOf(e.level) <= max &&
        typeof valueAt(e.forms, d.form) === "string" &&
        Object.entries(d.filter ?? {}).every(([k, v]) => String(valueAt(e.forms, k)) === v),
    );
    if (fits.length < 15) err(`drill ${d.pos} "${d.form}"${d.filter ? ` ${JSON.stringify(d.filter)}` : ""}: only ${fits.length} word cards at or below ${l.level} have this form (want 15+); check the path (${TOOLS[course].drillForms[d.pos]})`);
  }
  return { errors, warnings };
}
