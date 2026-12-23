// Reading English-Wiktionary entries (kaikki.org / wiktextract JSONL), and the helpers the per-language converters
// (tools/languages/) use to turn their inflection tables into the course format.

import { LANGUAGES } from "../../content/languages/index.ts";
import type { CourseId, Pos } from "../../content/schema.ts";

export type KForm = { form: string; tags?: string[]; source?: string };
export type KSense = { glosses?: string[]; tags?: string[]; form_of?: { word: string }[]; alt_of?: { word: string }[] };
export type KEntry = {
  word: string;
  pos: string;
  lang_code: string;
  forms?: KForm[];
  senses?: KSense[];
  sounds?: { ipa?: string }[];
  head_templates?: { name: string; expansion?: string }[];
  inflection_templates?: { name: string }[];
};

const POS_MAP: Record<string, Pos> = {
  noun: "noun",
  verb: "verb",
  adj: "adj",
  adv: "adv",
  pron: "pron",
  det: "pron", // этот, ăsta: shown with the pronouns
  article: "det",
  prep: "prep",
  postp: "prep",
  conj: "conj",
  num: "num",
  particle: "part",
  intj: "interj",
  phrase: "phrase",
  prep_phrase: "phrase",
  adv_phrase: "phrase",
};
export const mapPos = (pos: string): Pos | null => POS_MAP[pos] ?? null;

/** Lookup key for a written word: lower case, NFC, no stress marks, the language's folded letters (Russian ё → е, Romanian cedillas → commas). */
export function key(course: CourseId, s: string): string {
  const lang = LANGUAGES[course];
  return lang.fold(lang.lower(s).normalize("NFD").replace(/[́̀]/g, "").normalize("NFC"));
}

/** Whether a headword is usable as a course lemma (script, no older spelling such as Russian pre-reform). */
export function validHeadword(course: CourseId, word: string): boolean {
  if (!LANGUAGES[course].inScript(word)) return false;
  if (word !== LANGUAGES[course].lower(word)) return false; // names and abbreviations (И, ПО)
  if (LANGUAGES[course].oldSpelling?.(word)) return false;
  return true;
}

const BAD_SENSE = new Set(["archaic", "obsolete", "dated", "rare", "misspelling", "nonstandard", "pre-reform", "Internet", "dialectal", "regional"]);

/** Senses a learner may need: not form-of/alt-of, not archaic etc. */
export function usableSenses(e: KEntry): KSense[] {
  return (e.senses ?? []).filter(
    // Derived nouns carry a "form-of" tag next to "noun-from-verb" (роди́тель, сто́имость) but are lemmas of their own.
    (s) =>
      s.glosses?.length &&
      !s.form_of &&
      !s.alt_of &&
      !(s.tags ?? []).some((t) => BAD_SENSE.has(t) || (t === "form-of" && !s.tags?.includes("noun-from-verb")) || t === "alt-of"),
  );
}

/** Lemmas a form refers to via "form of" / "alternative form of" senses. */
export function referredLemmas(e: KEntry): string[] {
  return (e.senses ?? []).flatMap((s) => [...(s.form_of ?? []), ...(s.alt_of ?? [])].map((x) => x.word));
}

const SKIP_TAGS = new Set(["dated", "table-tags", "inflection-template", "class", "romanization", "archaic", "obsolete", "rare", "poetic"]);

/** Word forms of an entry (head and tables) in the language's script, for lookups. */
export function allForms(course: CourseId, e: KEntry): KForm[] {
  return (e.forms ?? []).filter((f) => f.form && f.form !== "-" && !(f.tags ?? []).some((t) => SKIP_TAGS.has(t)) && LANGUAGES[course].inScript(f.form));
}

const plainOf = (s: string) => s.normalize("NFD").replace(/[\u0301\u0300]/g, "").normalize("NFC");

/** The headword as written in the dictionary (Russian: with stress); falls back to a table form of the same spelling. */
const CASE_TAGS = new Set(["nominative", "genitive", "dative", "accusative", "instrumental", "prepositional", "vocative"]);

/**
 * Forms that belong to this headword. Personal pronouns share one table listing every pronoun (я, ты, он … in each
 * case); there only the column of the headword counts: same person/number/gender tags, and the same position among
 * forms with those tags (я and мы are both just "first-person", я comes first).
 */
export function ownForms(course: CourseId, e: KEntry): KForm[] {
  const forms = allForms(course, e);
  if (!forms.some((f) => f.tags?.includes("personal") && f.tags.includes("pronoun"))) return forms;
  const column = new Map<KForm, string>();
  const seen = new Map<string, number>();
  for (const f of forms) {
    if (!f.source) continue;
    const tags = f.tags ?? [];
    const caseTag = tags.find((t) => CASE_TAGS.has(t)) ?? "";
    const sig = tags.filter((t) => !CASE_TAGS.has(t) && t !== "personal" && t !== "pronoun").sort().join(",");
    const n = seen.get(`${caseTag}|${sig}`) ?? 0;
    seen.set(`${caseTag}|${sig}`, n + 1);
    column.set(f, `${sig}#${n}`);
  }
  const head = forms.find((f) => f.source && f.tags?.includes("nominative") && plainOf(f.form) === e.word);
  if (!head) return forms.filter((f) => !f.source);
  return forms.filter((f) => !f.source || column.get(f) === column.get(head));
}

export function canonical(e: KEntry): string | null {
  return (
    e.forms?.find((f) => f.tags?.includes("canonical"))?.form ??
    e.forms?.find((f) => f.source && f.form !== e.word && plainOf(f.form) === e.word && !f.tags?.includes("dated"))?.form ??
    null
  );
}

export function ipaOf(e: KEntry): string | null {
  const ipa = e.sounds?.find((s) => s.ipa)?.ipa;
  return ipa ? ipa.replace(/^[/[]|[/\]]$/g, "") : null;
}

const GLOSS_LABELS = new Set(["colloquial", "informal", "formal", "figuratively", "slang", "vulgar", "derogatory", "humorous", "ironic", "literary", "offensive", "euphemistic", "perfective", "imperfective", "transitive", "intransitive", "reflexive", "impersonal"]);

export function glossesOf(e: KEntry): string[] {
  return usableSenses(e).map((s) => {
    const labels = (s.tags ?? []).filter((t) => GLOSS_LABELS.has(t));
    return `${labels.length ? `[${labels.join(", ")}] ` : ""}${s.glosses!.at(-1)}`;
  });
}

// ---------- inflection tables ----------

/** Looks up a form by its tags (want all, none of `not`), as the course writes it; for the converters in tools/languages/. */
export function finder(course: CourseId, e: KEntry, written: (form: string) => string, tableOnly = true) {
  const forms = allForms(course, e).filter((f) => !tableOnly || f.source === "declension" || f.source === "conjugation" || f.source === "inflection");
  return (want: string[], not: string[] = []) => {
    const f = forms.find((x) => want.every((t) => x.tags?.includes(t)) && !not.some((t) => x.tags?.includes(t)));
    return f ? written(f.form) : null;
  };
}

export const CASES = [
  ["nom", "nominative"],
  ["gen", "genitive"],
  ["dat", "dative"],
  ["acc", "accusative"],
  ["ins", "instrumental"],
  ["prep", "prepositional"],
] as const;
export const PERSONS = [
  ["sg1", "first-person", "singular"],
  ["sg2", "second-person", "singular"],
  ["sg3", "third-person", "singular"],
  ["pl1", "first-person", "plural"],
  ["pl2", "second-person", "plural"],
  ["pl3", "third-person", "plural"],
] as const;

/** The object if every form was found, else null. */
export function all<T extends Record<string, string | null>>(o: T): { [K in keyof T]: string } | null {
  return Object.values(o).every((v) => v) ? (o as { [K in keyof T]: string }) : null;
}
