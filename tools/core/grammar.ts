// Grammar step: the syllabus, what a worker is asked for one lesson, the answer format, and the checks.
// The syllabus comes from the official level descriptions (content/courses/<course>/grammar-syllabus.json);
// workers write the explanations and exercises, taking example sentences from Tatoeba where they can.

import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { COURSES, GRAMMAR_GUIDE, SOURCES } from "../../content/courses.ts";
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
import { checkRoSpelling, checkRuStress, foreignLettersInEnglish, mixedScriptWords, normalizeText, stripStress } from "../text.ts";
import { dictFor, dictionaryIssues, formStrings, type Issue } from "./check.ts";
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
/** Lemmas ("lemma|pos", kept lemmas only) a written form can belong to. */
export function lemmasOf(course: CourseId, form: string): string[] {
  if (!lemmaCache.has(course)) {
    const map = new Map<string, string[]>();
    for (const line of fs.readFileSync(path.join(buildDir(course), "lemmas.tsv"), "utf8").split("\n")) {
      const [f, lemmas] = line.split("\t");
      if (lemmas) map.set(f, lemmas.split(";"));
    }
    // The word cards' own tables, too: lemmas.tsv only has the forms seen in the frequency list (joia, vacanța are not).
    for (const e of loadWords(course).entries) {
      const l = `${e.lemma}|${e.pos}`;
      // Romanian past participles agree like adjectives: format, formată, formați, formate.
      const extra =
        e.forms.kind === "ro-verb" && /[ts]$/.test(e.forms.participle)
          ? roParticipleForms(e.forms.participle)
          : // Regular Russian comparatives (светле́е) are missing from many cards; the stress is still checked against Wiktionary.
            e.forms.kind === "ru-adj" && !e.forms.comparative && /[ыи]й$/.test(stripStress(e.forms.long.m))
            ? [`${stripStress(e.forms.long.m).slice(0, -2)}ее`]
            : [];
      for (const f of [...formStrings(e.forms), ...extra]) {
        const last = f.split(" ").pop()!;
        const k = key(course, last);
        if (!/^[\p{L}-]+$/u.test(k)) continue;
        const have = map.get(k) ?? [];
        if (!have.includes(l)) map.set(k, [...have, l]);
      }
    }
    // Romanian ordinals are built from the numbers (al doilea / a doua, al treilea / a treia): forms of the number's card.
    if (course === "ro")
      for (const [n, forms] of Object.entries(RO_ORDINALS))
        for (const f of forms) {
          const l = `${n}|num`;
          map.set(f, [...(map.get(f) ?? []).filter((x) => x !== l), l]);
        }
    lemmaCache.set(course, map);
  }
  return lemmaCache.get(course)!.get(key(course, form)) ?? [];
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

/** Romanian ordinals 2-10 by cardinal (masculine al …-lea, feminine a …-a). "Primul / întâi" have their own cards. */
const RO_ORDINALS: Record<string, string[]> = {
  doi: ["doilea", "doua"],
  trei: ["treilea", "treia"],
  patru: ["patrulea", "patra"],
  cinci: ["cincilea", "cincea"],
  șase: ["șaselea", "șasea"],
  șapte: ["șaptelea", "șaptea"],
  opt: ["optulea", "opta"],
  nouă: ["nouălea", "noua"],
  zece: ["zecelea", "zecea"],
};

const PREPOSITIONS = new Set(["за", "на", "по", "под", "из", "без", "до", "от"]);

/** The four agreeing forms of a Romanian past participle ending in -t or -s. */
const roParticipleForms = (p: string) => [p, `${p}ă`, `${p.slice(0, -1)}${p.endsWith("t") ? "ți" : "și"}`, `${p}e`];

/** Short forms of Romanian words before a hyphen: într-un, dintr-o, așteptându-l. */
const RO_HYPHEN_PARTS: Record<string, string> = { într: "în", dintr: "din", printr: "prin" };

/**
 * The parts of a written word that have their own word cards. Romanian clitic clusters (l-am, spune-mi, într-un) count
 * by their parts, a part of one letter being a clitic; a hyphenated word that is a word of its own (e-mail) stays whole.
 */
export function wordParts(course: CourseId, w: string): string[] {
  if (course !== "ro" || !w.includes("-") || lemmasOf(course, w).length) return [w];
  return w
    .split("-")
    .filter((p) => p.length > 1)
    .map((p) => RO_HYPHEN_PARTS[key(course, p)] ?? (/(ând|ind)u$/.test(p) ? p.slice(0, -1) : p));
}

export const wordsOf = (text: string) => text.match(/[\p{L}́]+(?:-[\p{L}́]+)*/gu) ?? [];

/** Words of a sentence above `level` or not in the course at all (names, i.e. capitalised words inside the sentence, excepted). */
export function wordsAbove(course: CourseId, text: string, level: Level): string[] {
  const max = LEVELS.indexOf(level);
  const out: string[] = [];
  wordsOf(text).forEach((w, i) => {
    if (i > 0 && w[0] !== w[0].toLowerCase()) return;
    for (const p of wordParts(course, w)) {
      const l = vocabularyLevel(course, p);
      if (l === null ? !(course === "ro" && p.length <= 2) : LEVELS.indexOf(l) > max) out.push(p);
    }
  });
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

/** Paths into each course's forms tables that a drill may ask for. */
const DRILL_FORMS: Record<CourseId, Record<string, string>> = {
  ru: {
    noun: "singular.nom|gen|dat|acc|ins|prep, plural.nom|gen|dat|acc|ins|prep (filter: gender m/f/n, animate true/false)",
    verb: "nonPast.sg1|sg2|sg3|pl1|pl2|pl3, past.m|f|n|pl, imperative.sg|pl (filter: aspect impf/pf)",
    adj: "long.m|f|n|pl, short.m|f|n|pl, comparative",
  },
  ro: {
    noun: "sgIndef, sgDef, plIndef, plDef, genDatSgDef, genDatPlDef (filter: gender m/f/n)",
    verb: "present.sg1|sg2|sg3|pl1|pl2|pl3, conjunctive3, participle, imperative.sg|pl (filter: group I, I-ez, II, III, IV, IV-esc, IV-ăsc, irregular)",
    adj: "mSg, fSg, mPl, fPl",
  },
};

export function grammarInstructions(course: CourseId) {
  const drills = Object.entries(DRILL_FORMS[course]).map(([pos, paths]) => `- ${pos}: ${paths}`).join("\n");
  return `${GRAMMAR_GUIDE}\n\nForm paths a drill may use in this course:\n${drills}\n\n## Language rules\n\nThese rules were written for the vocabulary cards; for lessons, the rules on stress marks and spelling apply to every target-language word you write, including those inside English text, tables, hints, answers and options.\n\n${COURSES[course].styleGuide}`;
}

export function grammarTask(course: CourseId, lesson: SyllabusLesson) {
  const all = loadSyllabus(course).lessons;
  const i = all.findIndex((l) => l.id === lesson.id);
  const line = (l: SyllabusLesson) => `- ${l.level} ${l.title}: ${l.points.map((p) => p.split(":")[0].split(" (")[0]).join("; ")}`;
  const official = course === "ru" ? "TRKI standards" : "Descrierea minimală a limbii române";
  return [
    `Write the grammar lesson "${lesson.title}" (${lesson.id}), level ${lesson.level}, lesson ${i + 1} of ${all.length} in the ${COURSES[course].name} course.`,
    ``,
    `Cover these points (from the ${official}), in an order that suits teaching:`,
    ...lesson.points.map((p) => `- ${p}`),
    ``,
    `Earlier lessons (the learner knows these; refer back briefly instead of re-explaining):`,
    ...(i ? all.slice(0, i).map(line) : ["- none: this is the first lesson"]),
    ``,
    `Later lessons (do not teach these here; if you must use one, keep it in a fixed phrase and say it comes later):`,
    ...(i < all.length - 1 ? all.slice(i + 1).map((l) => `- ${l.level} ${l.title}`) : ["- none"]),
    ``,
    `Tools (run from the repository root):`,
    `- npm run -s jobs -- sentences ${course} '<regex>' --level=${lesson.level}   Tatoeba sentences matching the pattern, easiest first, with the words above ${lesson.level}. The pattern is matched against the lower-case text${course === "ru" ? " without stress marks and with ё written as е" : ""}.`,
    `- npm run -s jobs -- word ${course} <lemma>   a word card's level, translations and full inflection table.`,
  ].join("\n");
}

// ---------- answer → lesson ----------

/** Letters only, no accents, lower case: Tatoeba text with added stress marks or fixed diacritics still matches. */
export const loose = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ş", "s").replaceAll("ţ", "t");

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

/** Russian words of a mixed string; endings and stems written with a hyphen (-ом, книг-) are not words. */
export const ruTokens = (s: string) => (s.match(/-?[\p{Script=Cyrillic}́]+(?:-[\p{Script=Cyrillic}́]+)*-?/gu) ?? []).filter((t) => !t.startsWith("-") && !t.endsWith("-"));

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
  for (const e of t.english) if (foreignLettersInEnglish(course, plainEnglish(e))) warnings.push(`English translation contains ${course} letters: "${e}"`);
  for (const x of [...t.sentences, ...t.mixed]) for (const w of mixedScriptWords(x)) errors.push(`Latin letters inside Cyrillic word "${w}"`);
  if (course === "ru") {
    const dict = dictFor(course);
    const unmarkedInDict = (w: string) => dict?.get(key(course, w))?.some((v) => v === w.toLowerCase()) ?? false;
    const seen = new Set<string>();
    for (const x of [...t.sentences, ...t.mixed]) {
      const tokens = ruTokens(x);
      tokens.forEach((w, i) => {
        // In set phrases the stress moves onto a preposition and the noun has none: за́ город, на́ руку, по́ полу.
        const afterStressedPreposition = i > 0 && /^[а-яё]{1,3}́$/i.test(tokens[i - 1]) && PREPOSITIONS.has(stripStress(tokens[i - 1]).toLowerCase());
        if (seen.has(w) && !afterStressedPreposition) return;
        seen.add(w);
        const problem = checkRuStress(w);
        if (problem === "missing stress mark" && afterStressedPreposition) return;
        if (problem && !(problem === "missing stress mark" && unmarkedInDict(w))) errors.push(`"${w}": ${problem}`);
      });
      for (const s of dictionaryIssues(course, ruTokens(x).join(" ")).stress) errors.push(`stress of ${s}`);
    }
    // Russian words in tables, hints and options are checked against Wiktionary too (English text has no Cyrillic).
    const odd = new Set(t.mixed.flatMap((x) => dictionaryIssues(course, ruTokens(x).join(" ")).unknown));
    if (odd.size) warnings.push(`words in tables, hints or options not in Wiktionary (typo? wrong form?): ${[...odd].join(", ")}`);
  } else {
    for (const x of [...t.sentences, ...t.mixed]) for (const msg of checkRoSpelling(x)) (msg.startsWith("cedilla") ? errors : warnings).push(msg);
  }
  const unknown = new Set(t.sentences.flatMap((x) => dictionaryIssues(course, x).unknown));
  if (unknown.size) warnings.push(`words not in Wiktionary (typo? ${course === "ro" ? "diacritics?" : "ё?"}): ${[...unknown].join(", ")}`);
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
      const hint = x.hint && course === "ro" ? x.hint.replace(/^a /, "") : x.hint; // Romanian infinitives come with "a"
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
    if (fits.length < 15) err(`drill ${d.pos} "${d.form}"${d.filter ? ` ${JSON.stringify(d.filter)}` : ""}: only ${fits.length} word cards at or below ${l.level} have this form (want 15+); check the path (${DRILL_FORMS[course][d.pos]})`);
  }
  return { errors, warnings };
}
