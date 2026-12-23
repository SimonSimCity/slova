// Data format for the vocabulary of every course.
// One app, several courses: each course teaches one target language to English speakers.
// The same Zod schemas drive the job files (answer format), the validator and, later, the app.

import { z } from "zod";

export const LEVELS = ["A1", "A2", "B1"] as const;
export const Level = z.enum(LEVELS);
export type Level = z.infer<typeof Level>;

export const COURSE_IDS = ["ru", "ro", "tr"] as const;
export const CourseId = z.enum(COURSE_IDS);
export type CourseId = z.infer<typeof CourseId>;

/** Ids of lessons, texts and tests: "<course>:<rest>". */
const idPattern = (rest: string) => new RegExp(`^(${COURSE_IDS.join("|")}):${rest}$`);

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

// ---------- Turkish word forms ----------
// No gender, no articles. Suffix vowels follow vowel harmony and some stems change before a vowel (kitap → kitabı,
// ağız → ağzı), so the tables show the forms learners cannot work out from the lemma alone.

const TrCases = z.object({ nom: z.string(), acc: z.string(), dat: z.string(), loc: z.string(), abl: z.string(), gen: z.string() });

export const TrNounForms = z.object({
  kind: z.literal("tr-noun"),
  singular: TrCases.describe("acc is the definite accusative (kitabı)"),
  plural: TrCases.nullable(),
  possessive: PersonForms.nullable().describe("One thing possessed: kitabım, kitabın, kitabı, kitabımız, kitabınız, kitapları"),
});

export const TrVerbForms = z.object({
  kind: z.literal("tr-verb"),
  government: z.string().nullable().describe("Case of the object, e.g. '-i (accusative)', '-e (dative)', '-den (ablative)'; null if none"),
  present: PersonForms.describe("Present continuous: geliyorum, geliyorsun …"),
  past: PersonForms.describe("Past (-di): geldim, geldin …"),
  future: PersonForms.describe("Future: geleceğim, geleceksin …"),
  aorist: z.object({ positive: z.string(), negative: z.string() }).describe("Aorist (simple present), 3rd person singular: gelir, gelmez"),
  negative: z.object({ present: z.string(), past: z.string() }).describe("3rd person singular: gelmiyor, gelmedi"),
  imperative: z.object({ sg: z.string(), pl: z.string() }),
});

const NoForms = z.object({ kind: z.literal("none") });

export const RuForms = z.discriminatedUnion("kind", [RuNounForms, RuVerbForms, RuAdjForms, NoForms]);
export const RoForms = z.discriminatedUnion("kind", [RoNounForms, RoVerbForms, RoAdjForms, NoForms]);
export const TrForms = z.discriminatedUnion("kind", [TrNounForms, TrVerbForms, NoForms]);

/** Each course's forms tables; kinds are prefixed with the course id ("ru-noun"). */
const FORMS = { ru: RuForms, ro: RoForms, tr: TrForms } satisfies Record<CourseId, z.ZodTypeAny>;
export type Forms = z.infer<(typeof FORMS)[CourseId]>;
export const formsSchemaFor = (course: CourseId) => FORMS[course];

// ---------- Word entry (what the app reads) ----------

function wordEntry<F extends z.ZodTypeAny>(forms: F) {
  return z.object({
    id: z.string(),
    rank: z.number().describe("Frequency rank in the course's lemma list"),
    lemma: z.string().describe("Dictionary form (Russian: without stress marks)"),
    stressed: z.string().nullable().describe("Russian only: lemma with stress mark; null for other languages"),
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

const ENTRIES = { ru: wordEntry(RuForms), ro: wordEntry(RoForms), tr: wordEntry(TrForms) } satisfies Record<CourseId, z.ZodTypeAny>;
export type WordEntry = z.infer<(typeof ENTRIES)[CourseId]>;
export const entrySchemaFor = (course: CourseId) => ENTRIES[course];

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

// ---------- Grammar lessons (content/courses/<course>/grammar.json) ----------
// Text fields use a small Markdown subset: paragraphs, **bold**, *italic* for target-language words, "- " bullet lists.
// Target-language text follows the same rules as the vocabulary (Russian: stress marks; Romanian: ș/ț with comma).

/** A sentence in a lesson; same as a word example, without its own level (it has the lesson's). */
export const LessonExample = z.object({
  text: z.string(),
  en: z.string(),
  source: z.string().nullable().describe('"tatoeba:<id>" or null'),
});

export const LessonTable = z.object({
  caption: z.string().nullable(),
  head: z.array(z.string()).describe("Column headings"),
  rows: z.array(z.array(z.string())).describe("Each row has as many cells as head; endings are written with a hyphen (-ом)"),
});

export const LessonSection = z.object({
  heading: z.string(),
  body: z.string().describe("Explanation in English, Markdown subset"),
  table: LessonTable.nullable(),
  examples: z.array(LessonExample),
});

/** Fill in the gap: the learner types the missing word(s). Russian answers are compared without stress marks. */
export const GapExercise = z.object({
  kind: z.literal("gap"),
  text: z.string().describe('Sentence with exactly one "___"'),
  hint: z.string().nullable().describe("Base form shown in brackets after the gap (Москва́, a merge), or null"),
  answer: z.string().describe("The missing word(s), exactly as in the full sentence"),
  accept: z.array(z.string()).describe("Other correct answers, usually []"),
  en: z.string().describe("English translation of the full sentence"),
  explain: z.string().describe("One sentence: why this form (shown after answering)"),
});

/** Pick the right option for the gap. */
export const ChoiceExercise = z.object({
  kind: z.literal("choice"),
  text: z.string().describe('Sentence with exactly one "___"'),
  options: z.array(z.string()).describe("2-4 options; exactly one fits"),
  answer: z.number().int().describe("Index of the correct option"),
  en: z.string(),
  explain: z.string(),
});

export const Exercise = z.discriminatedUnion("kind", [GapExercise, ChoiceExercise]);
export type Exercise = z.infer<typeof Exercise>;

/**
 * Practice generated by the app from the course's inflection tables (open data, not written by hand): it shows a word
 * card's lemma and asks for one form, e.g. { pos: "noun", form: "singular.prep" } → "Москва́ → Москве́".
 */
export const FormDrill = z.object({
  prompt: z.string().describe('English instruction, e.g. "Where? Give the prepositional singular."'),
  pos: z.enum(["noun", "verb", "adj"]),
  form: z.string().describe('Path into the forms table, e.g. "singular.prep", "nonPast.sg1", "past.f", "plDef", "conjunctive3"'),
  frame: z.string().nullable().describe('Optional context with "___" for the form, e.g. "я ___" or "două ___"; null if none'),
  filter: z.record(z.string(), z.string()).nullable().describe('Restrict by a field of the forms table, e.g. {"gender": "f"} or {"aspect": "impf"}; null for all'),
});

export function grammarLesson(course: CourseId) {
  return z.object({
    id: z.string().regex(idPattern("g:[a-z0-9-]+")),
    course: z.literal(course),
    level: Level,
    order: z.number().int().describe("Position in the course's syllabus"),
    title: z.string(),
    goal: z.string().describe('One sentence: "After this lesson you can …"'),
    sections: z.array(LessonSection),
    summary: z.array(z.string()).describe("3-6 key points"),
    exercises: z.array(Exercise),
    drills: z.array(FormDrill),
  });
}
export type GrammarLesson = z.infer<ReturnType<typeof grammarLesson>>;

export type GrammarFile = { schemaVersion: 1; course: CourseId; syllabusSource: string; sources: string[]; lessons: GrammarLesson[] };

/** content/courses/<course>/grammar-syllabus.json: what each lesson covers, from the official level descriptions. */
export type SyllabusLesson = { id: string; level: Level; title: string; points: string[] };
export type Syllabus = { source: string; lessons: SyllabusLesson[] };

// ---------- Reading texts (content/courses/<course>/texts.json) ----------
// Short graded texts written for the course: a dialogue, a story, a message, a notice. The app shows them sentence by
// sentence with the English translation on demand; a tap on a word opens its card (links) or its glossary entry.

export const TEXT_KINDS = ["dialogue", "story", "message", "email", "notice", "article"] as const;
export const TextKind = z.enum(TEXT_KINDS);

export const TextSentence = z.object({
  speaker: z.string().nullable().describe("Dialogues: the speaker's name or role in the target language; null otherwise"),
  text: z.string().describe("One sentence in the target language (Russian: with stress marks)"),
  en: z.string().describe("Natural English translation of this sentence"),
  para: z.boolean().describe("true if a new paragraph (or, in a message, a new block such as the greeting) starts with this sentence"),
});

/** A word of the text that is above the text's level or not in the course: explained in place. */
export const GlossEntry = z.object({
  form: z.string().describe("The word exactly as it appears in the text (without stress marks is fine)"),
  lemma: z.string().describe("Dictionary form (Russian: with stress mark; Romanian verbs with 'a')"),
  en: z.string().describe("English meaning in this text"),
});

/** Comprehension question in the target language; the app shuffles the options. */
export const TextQuestion = z.object({
  question: z.string().describe("Question in the target language"),
  en: z.string().describe("English translation of the question"),
  options: z.array(z.string()).describe("3 options in the target language; exactly one is right according to the text"),
  answer: z.number().int().describe("Index of the right option"),
  explain: z.string().describe("English, one sentence: where the text says so"),
});

export function readingText(course: CourseId) {
  return z.object({
    id: z.string().regex(idPattern("t:[a-z0-9-]+")),
    course: z.literal(course),
    level: Level,
    order: z.number().int().describe("Position in the reading plan"),
    kind: TextKind,
    topic: Tag,
    title: z.string().describe("Title in the target language"),
    titleEn: z.string(),
    grammar: z.array(z.string()).describe("Grammar lessons the text practises (ids)"),
    names: z.array(z.string()).describe("Names of people and places used in the text, as written there"),
    sentences: z.array(TextSentence),
    glossary: z.array(GlossEntry),
    questions: z.array(TextQuestion),
    /** Added when the text is merged: written form (lower case, no stress, ё as е) → ids of the word cards it can belong to. */
    links: z.record(z.string(), z.array(z.string())),
  });
}
export type ReadingText = z.infer<ReturnType<typeof readingText>>;
export type TextsFile = { schemaVersion: 1; course: CourseId; planSource: string; texts: ReadingText[] };

/** content/courses/<course>/reading-plan.json: what each text is about. */
export type PlannedText = { id: string; level: Level; kind: (typeof TEXT_KINDS)[number]; topic: keyof typeof TAGS; title: string; brief: string; grammar: string[] };
export type ReadingPlan = { source: string; texts: PlannedText[] };

// ---------- Mock tests (content/courses/<course>/tests.json) ----------
// One test per level, built like the official exams (Russian TRKI, Romanian language certificates): vocabulary and
// grammar, reading, listening (read aloud by the app's text-to-speech), writing and speaking (self-assessed with a
// checklist and a model answer). Target-language text follows the vocabulary's rules.

const TestChoice = z.object({
  question: z.string().describe("Question in the target language"),
  en: z.string().describe("English translation of the question"),
  options: z.array(z.string()).describe("3 options in the target language"),
  answer: z.number().int(),
});

export const GrammarItem = z.object({
  text: z.string().describe('Sentence with exactly one "___"'),
  en: z.string().describe("English translation of the full sentence"),
  options: z.array(z.string()).describe("3-4 options; exactly one fits"),
  answer: z.number().int(),
  explain: z.string().describe("English, one sentence: why"),
  lesson: z.string().nullable().describe("Id of the grammar lesson that teaches this point; null for a vocabulary item"),
});

export const ReadingItem = z.object({
  id: z.string(),
  kind: TextKind,
  title: z.string().describe("Title in the target language"),
  paragraphs: z.array(z.object({ text: z.string(), en: z.string() })).describe("The text; each paragraph with its English translation, shown after the test"),
  glossary: z.array(GlossEntry),
  questions: z.array(TestChoice.extend({ explain: z.string() })).describe("2-3 questions"),
});

export const ListeningItem = z.object({
  id: z.string(),
  lines: z.array(z.object({ speaker: z.enum(["A", "B"]), text: z.string(), en: z.string() })).describe("What the app reads aloud: an announcement, a message or a short dialogue"),
  ...TestChoice.shape,
  explain: z.string(),
});

const Phrase = z.object({ text: z.string(), en: z.string() });

export const WritingTask = z.object({
  id: z.string(),
  title: z.string().describe("Title in the target language"),
  task: z.string().describe("The task in the target language"),
  taskEn: z.string(),
  minWords: z.number().int(),
  maxWords: z.number().int(),
  minutes: z.number().int(),
  sample: z.string().describe("A model answer within the word limits"),
  sampleEn: z.string(),
  checklist: z.array(z.string()).describe("4-6 English points the learner checks their text against"),
});

export const SpeakingTask = z.object({
  id: z.string(),
  title: z.string().describe("Title in the target language"),
  task: z.string(),
  taskEn: z.string(),
  seconds: z.number().int(),
  questions: z.array(Phrase).describe("3-5 guiding questions"),
  phrases: z.array(Phrase).describe("3-5 useful sentence starters"),
  sample: z.string().describe("A model answer, spoken style"),
  sampleEn: z.string(),
  checklist: z.array(z.string()),
});

export const TEST_SECTIONS = ["grammar", "reading", "listening", "production"] as const;
export type TestSection = (typeof TEST_SECTIONS)[number];

export function levelTest(course: CourseId) {
  return z.object({
    id: z.string().regex(idPattern("test:(a1|a2|b1)")),
    course: z.literal(course),
    level: Level,
    grammar: z.array(GrammarItem),
    reading: z.array(ReadingItem),
    listening: z.array(ListeningItem),
    writing: z.array(WritingTask),
    speaking: z.array(SpeakingTask),
  });
}
export type LevelTest = z.infer<ReturnType<typeof levelTest>>;
export type TestsFile = { schemaVersion: 1; course: CourseId; model: string; tests: LevelTest[] };
