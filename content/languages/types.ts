// What a target language brings: course metadata, the rules handed to the workers, and the text rules shared by the
// pipeline and the app. Pure code (no node imports), so the app can use it too.

import type { CourseId, Level } from "../schema.ts";

export type Language = {
  id: CourseId;
  /** Name of the target language as shown in the app. */
  name: string;
  /** Name of the language in the language itself (course switch). */
  native: string;
  /** BCP 47 tag for text-to-speech. */
  ttsLang: string;
  /** Target number of words per level (A1/A2/B1), modelled on Nordlys' 520/981/999 split. */
  levelTargets: Record<Level, number>;
  /** Frequency list from hermitdave/FrequencyWords (OpenSubtitles 2018, CC BY-SA 4.0). */
  frequencyUrl: string;
  /** English Wiktionary extract for the language (kaikki.org / wiktextract, CC BY-SA 4.0). */
  wiktionaryUrl: string;
  /** Tatoeba language code (ISO 639-3). */
  tatoeba: string;
  /** Rules specific to this language, appended to the shared worker instructions. */
  styleGuide: string;
  /** The official sources, as the worker tasks and the app name them. */
  official: {
    /** Where content/courses/<course>/core.txt comes from ("the official … lists"). */
    coreLists: string;
    /** Where the grammar syllabus comes from ("from the …"). */
    syllabus: string;
    /** The exams the mock tests are built like: tests.json "model". */
    testModel: string;
    /** The same, short, for the app ("modelled on the official exams (…)"). */
    exams: string;
  };
  /** Words carry stress marks (Russian): headwords have a stressed form and the checker compares stress with Wiktionary. */
  stress: boolean;
  /** Written in a script of its own: titles must contain its letters (a Latin-letter title is English). */
  ownScript: boolean;

  // ---------- text rules ----------

  lower(s: string): string;
  /** The course's spelling of NFC text, for variants sources use (Romanian cedilla ş ţ → comma ș ț). */
  spelling(s: string): string;
  /** Letters a lookup does not distinguish, on lower-case text without stress marks (Russian ё → е). */
  fold(s: string): string;
  /** Further folding for answers typed on a keyboard without the language's letters (Romanian ă â î ș ț). */
  foldLoose(s: string): string;
  /** Whether a word (or form) is written in the language's alphabet. */
  inScript(s: string): boolean;
  /** Spellings of an older norm that Wiktionary lists (Russian pre-reform letters): not course lemmas. */
  oldSpelling?(word: string): boolean;
  /** Whether text contains letters of the language rather than English (catches untranslated text in English fields). */
  hasOwnLetters(text: string): boolean;

  // ---------- typed answers in the app ----------

  /** Letter buttons under answer fields, for letters a keyboard may lack. */
  letters?: string[];
  /** Rows of the optional on-screen keyboard (a script of its own). */
  keyboard?: string[];
  /** Words in front of an answer that may be left out but must be right when given. */
  particles?: {
    /** All of them, also typed without diacritics: "o carte", "a merge". */
    answer: string[];
    /** The articles among them: a wrong article gets its own verdict. */
    articles: string[];
    /** Those a table form starts with, indexed also without them: "o carte", "a face", "să facă". */
    forms: string[];
  };
  /** Note on a right answer that differs in a letter the fold ignores (Russian ё typed as е), or null. */
  answerNote?(expected: string, input: string): string | null;
};
