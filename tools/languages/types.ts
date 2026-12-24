// What a target language brings to the pipeline: converting Wiktionary's tables, the checks of target-language text,
// and the vocabulary rules of lessons, texts and tests. Course metadata and the shared text rules: content/languages/.

import type { Forms, Pos, WordEntry } from "../../content/schema.ts";
import type { KEntry } from "../core/wiktionary.ts";

/** Wiktionary's spelling dictionary (content/build/<course>/dict.tsv): lookup key → the forms as Wiktionary writes them. */
export type Dict = Map<string, string[]>;

/** What the generic checks hand a language's own checks. */
export type CheckContext = {
  /** null until npm run build:lexicon has run. */
  dict: Dict | null;
  /** Words of a text Wiktionary does not know, and stress that differs from Wiktionary's (check.ts). */
  dictionaryIssues(text: string): { unknown: string[]; stress: string[] };
};

export type LanguageTools = {
  // ---------- Wiktionary ----------

  /** A Wiktionary form as the course writes it (Russian: only the stress marks the course uses). */
  written(form: string): string;
  /** The entry's inflection table in the course format; null if it has none (or an incomplete one). `popularity` ranks candidate words. */
  convertForms(pos: "noun" | "verb" | "adj", e: KEntry, popularity: (word: string) => number): Forms | null;
  /** Parts of speech that have a forms table (default noun, verb, adj; Turkish adjectives do not inflect). */
  tablePos?: Pos[];
  /** Parts of speech whose headword is not the likelier reading of a subtitle form spelled the same. */
  noHeadwordBonus?: Pos[];

  // ---------- checks ----------

  /** What to suspect when a word is not in Wiktionary ("ё?", "diacritics?"). */
  typoHint: string;
  /** Single-letter words that are real words and may count as a form of the headword. */
  oneLetterWords: RegExp;
  /** A word missing from the dictionary as written that is still right (Romanian articled nouns, Russian comparatives). */
  knownForm?(dict: Dict, w: string): boolean;
  /** For a word the dictionary has: the stress problem against Wiktionary's `variants` (shown as "stress of …"), or null. */
  stressIssue?(dict: Dict, w: string, variants: string[]): string | null;
  /** The language's own checks of a word card; `forms` are the target-language strings of its table. */
  checkEntry(e: WordEntry, c: CheckContext & { forms: string[]; err: (msg: string) => void; warn: (msg: string) => void }): void;
  /** The language's own checks of target-language text in lessons, texts and tests (full sentences, and text mixed with English). */
  textIssues(t: { sentences: string[]; mixed: string[] }, c: CheckContext & { errors: string[]; warnings: string[] }): void;

  // ---------- vocabulary of lessons, texts and tests ----------

  /** Forms of a card that its table implies but does not list (Romanian participle agreement, Russian comparatives). */
  impliedForms?(forms: Forms): string[];
  /** Beginnings of words that show an example uses the headword, when the default (the lemma minus its last three letters) does not fit (Turkish verb stems: ol-, ed-). */
  headwordStems?(e: WordEntry): string[];
  /** Shorter words a written word may be built from, longest first, for words no table lists (Turkish evdeyim → evde). */
  stems?(w: string): string[];
  /** Forms of a card that neither Wiktionary nor its table list, by lemma (Turkish mi: mısın, musun …). */
  extraForms?: Record<string, string[]>;
  /** Ordinals by cardinal, counted as forms of the number's card. */
  ordinals?: Record<string, string[]>;
  /** The parts of a hyphenated word that have their own cards (Romanian clitic clusters: l-am, într-un). */
  cliticParts?(w: string): string[];
  /** A word outside the course that is a clitic and needs no gloss. */
  clitic?(w: string): boolean;
  /** The word of a lesson exercise's hint (Romanian infinitives come with "a"). */
  hintWord?(hint: string): string;

  // ---------- worker tasks ----------

  /** Description of the answer's "government" field, for languages whose verb cards have one. */
  government?: string;
  /** Paths into the forms tables that a drill may ask for. */
  drillForms: Record<"noun" | "verb" | "adj", string>;
  /** How the sentence search folds the text, after "matched against the lower-case text". */
  searchNote: string;
};
