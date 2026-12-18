// Data format for the vocabulary of every course.
// One app, several courses: each course teaches one target language to English speakers.
// The same Zod schemas drive the job files (answer format), the validator and, later, the app.

import { z } from "zod";

export const LEVELS = ["A1", "A2", "B1"] as const;
export const Level = z.enum(LEVELS);
export type Level = z.infer<typeof Level>;

export const COURSE_IDS = ["ru", "ro"] as const;
export const CourseId = z.enum(COURSE_IDS);
export type CourseId = z.infer<typeof CourseId>;

/** Topic tags shared by all courses; keys are stable ids, values are the labels shown in the app. */
export const TAGS = {
  grammar: "Grammar words",
  questions: "Question words",
  everyday: "Everyday life",
  politeness: "Politeness and set phrases",
  time: "Time and calendar",
  quantities: "Quantities and numbers",
  place: "Place and direction",
  people: "People",
  family: "Family and relationships",
  body: "Body and health",
  food: "Food and drink",
  home: "Home and household",
  clothing: "Clothing",
  shopping: "Shopping and money",
  work: "Work and jobs",
  education: "School and learning",
  language: "Language",
  communication: "Communication and media",
  leisure: "Leisure and hobbies",
  travel: "Travel and transport",
  city: "Town and places",
  nature: "Nature and weather",
  animals: "Animals",
  colors: "Colours and shapes",
  qualities: "Qualities",
  feelings: "Feelings",
  thinking: "Thinking and opinions",
  actions: "Doing and acting",
  movement: "Movement",
  society: "Society and politics",
  officialdom: "Authorities and paperwork",
  culture: "Culture and traditions",
  technology: "Technology",
} as const;
export const Tag = z.enum(Object.keys(TAGS) as [keyof typeof TAGS, ...(keyof typeof TAGS)[]]);

export const POS = ["noun", "verb", "adj", "adv", "pron", "det", "prep", "conj", "num", "part", "interj", "phrase"] as const;
export const Pos = z.enum(POS);
export type Pos = z.infer<typeof Pos>;

/** A sentence in the target language with its English translation. */
export const Example = z.object({
  text: z.string().describe("Sentence in the target language (Russian: with stress marks)"),
  en: z.string().describe("Natural English translation"),
  level: Level,
  source: z.string().nullable().describe('"tatoeba:<id>" when taken from Tatoeba (CC BY 2.0 FR), null when written for the course'),
});
export type Example = z.infer<typeof Example>;

const Pronunciation = z.object({
  simple: z.string().describe("Pronunciation hint an English speaker can read without IPA"),
  ipa: z.string().describe("Broad IPA transcription, without slashes or brackets"),
});

// ---------- Russian word forms ----------
// Every Russian form carries a stress mark (combining acute, U+0301) on the stressed vowel
// of words with more than one syllable, unless the stressed vowel is ё.

const RuCases = z.object({ nom: z.string(), gen: z.string(), dat: z.string(), acc: z.string(), ins: z.string(), prep: z.string() });

export const RuNounForms = z.object({
  kind: z.literal("ru-noun"),
  gender: z.enum(["m", "f", "n", "common"]),
  animate: z.boolean(),
  indeclinable: z.boolean(),
  singular: RuCases.nullable().describe("null for plurale tantum"),
  plural: RuCases.nullable().describe("null for singulare tantum"),
});

// null for persons a verb does not use: impersonal verbs have only the 3rd person singular (plouă, тошни́т).
const Person = z.string().nullable();
const PersonForms = z.object({ sg1: Person, sg2: Person, sg3: z.string(), pl1: Person, pl2: Person, pl3: Person });

export const RuVerbForms = z.object({
  kind: z.literal("ru-verb"),
  aspect: z.enum(["impf", "pf", "both"]),
  aspectPartner: z.string().nullable().describe("The other verb of the aspect pair, stressed; null if none"),
  government: z.string().nullable().describe("Case pattern in Russian, e.g. 'кому́? что?'; null if intransitive"),
  nonPast: PersonForms.describe("Present tense for impf, simple future for pf (быть: future)"),
  past: z.object({ m: z.string(), f: z.string(), n: z.string(), pl: z.string() }),
  imperative: z.object({ sg: z.string(), pl: z.string() }).nullable(),
});

export const RuAdjForms = z.object({
  kind: z.literal("ru-adj"),
  long: z.object({ m: z.string(), f: z.string(), n: z.string(), pl: z.string() }),
  short: z.object({ m: z.string(), f: z.string(), n: z.string(), pl: z.string() }).nullable(),
  comparative: z.string().nullable(),
});

// ---------- Romanian word forms ----------
// Romanian always uses ș and ț with comma below (U+0219, U+021B), never the cedilla forms ş/ţ.

export const RoNounForms = z.object({
  kind: z.literal("ro-noun"),
  gender: z.enum(["m", "f", "n"]).describe("n = neuter (ambigen): masculine in the singular, feminine in the plural"),
  sgIndef: z.string().nullable().describe("with the article, e.g. 'o carte'; null for plural-only nouns (ochelari)"),
  sgDef: z.string().nullable().describe("e.g. 'cartea'"),
  plIndef: z.string().nullable().describe("e.g. 'cărți'"),
  plDef: z.string().nullable().describe("e.g. 'cărțile'"),
  genDatSgDef: z.string().nullable().describe("e.g. 'cărții'"),
  genDatPlDef: z.string().nullable().describe("e.g. 'cărților'"),
});

export const RoVerbForms = z.object({
  kind: z.literal("ro-verb"),
  infinitive: z.string().describe("With 'a', e.g. 'a face'"),
  group: z.enum(["I", "I-ez", "II", "III", "IV", "IV-esc", "IV-ăsc", "irregular"]),
  present: PersonForms.describe("Present indicative, without pronouns"),
  conjunctive3: z.string().describe("3rd person subjunctive with 'să', e.g. 'să facă'"),
  participle: z.string().describe("Past participle, e.g. 'făcut'"),
  imperative: z.object({ sg: z.string(), pl: z.string() }).nullable(),
});

export const RoAdjForms = z.object({ kind: z.literal("ro-adj"), mSg: z.string(), fSg: z.string(), mPl: z.string(), fPl: z.string() });

const NoForms = z.object({ kind: z.literal("none") });

export const RuForms = z.discriminatedUnion("kind", [RuNounForms, RuVerbForms, RuAdjForms, NoForms]);
export const RoForms = z.discriminatedUnion("kind", [RoNounForms, RoVerbForms, RoAdjForms, NoForms]);
export type Forms = z.infer<typeof RuForms> | z.infer<typeof RoForms>;
export const formsSchemaFor = (course: CourseId) => (course === "ru" ? RuForms : RoForms);

// ---------- Word entry (what the app reads) ----------

function wordEntry<F extends z.ZodTypeAny>(forms: F) {
  return z.object({
    id: z.string(),
    rank: z.number().describe("Frequency rank in the course's lemma list"),
    lemma: z.string().describe("Dictionary form (Russian: without stress marks)"),
    stressed: z.string().nullable().describe("Russian only: lemma with stress mark; null for Romanian"),
    pos: Pos,
    level: Level,
    translations: z.array(z.string()).describe("1-4 English translations, most common first"),
    explanation: z.string().describe("2-3 English sentences: meaning, usage, grammar the learner needs"),
    confusions: z.string().nullable().describe("Note on a typical mix-up, or null"),
    mnemonic: z.string().nullable().describe("Memory aid, only if genuinely helpful, else null"),
    pronunciation: Pronunciation,
    forms,
    examples: z.array(Example).describe("Exactly three: one A1, one A2, one B1, in that order"),
    tags: z.array(Tag).describe("1-3 topic tags"),
  });
}

export const RuWordEntry = wordEntry(RuForms);
export const RoWordEntry = wordEntry(RoForms);
export type WordEntry = z.infer<typeof RuWordEntry> | z.infer<typeof RoWordEntry>;
export const entrySchemaFor = (course: CourseId) => (course === "ru" ? RuWordEntry : RoWordEntry);

export type WordsFile = {
  schemaVersion: 2;
  course: CourseId;
  datasetVersion: string;
  sources: string[];
  tags: typeof TAGS;
  entries: WordEntry[];
  /** Lemmas from the frequency list that were reviewed and left out of the course. */
  dropped: { id: string; reason: string }[];
};

// ---------- Lexicon draft (built from Wiktionary + Tatoeba by tools/build-lexicon.ts) ----------

export type Draft = {
  id: string;
  rank: number;
  count: number;
  lemma: string;
  pos: Pos;
  stressed: string | null;
  ipa: string | null;
  /** English senses from Wiktionary, with usage labels in brackets. */
  glosses: string[];
  /** Inflection table converted to the course format; null if Wiktionary has none. */
  forms: Forms | null;
  /** Word forms of this lemma seen in the frequency list, most frequent first. */
  seen: string[];
  /** Tatoeba sentences containing a form of the lemma, with an English translation. */
  candidates: { id: number; text: string; en: string }[];
};
