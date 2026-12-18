// Reading English-Wiktionary entries (kaikki.org / wiktextract JSONL) and converting their
// inflection tables into the course format.

import type { CourseId, Forms, Pos } from "../../content/schema.ts";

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

/** Lookup key for a written word: lower case, NFC, no stress marks, Russian ё folded to е, Romanian cedillas to commas. */
export function key(course: CourseId, s: string): string {
  let out = s.toLowerCase().normalize("NFD").replace(/[́̀]/g, "").normalize("NFC");
  if (course === "ru") out = out.replaceAll("ё", "е");
  else out = out.replaceAll("ş", "ș").replaceAll("ţ", "ț");
  return out;
}

const RU_VOWEL = /[аеёиоуыэюя]/giu;

/** Russian form as the course writes it: acute only, none on one-syllable words or words with ё. */
export function cleanRu(s: string): string {
  let out = s.normalize("NFD").replace(/̀/g, "").normalize("NFC");
  // NFC turns "и" + U+0306 back into "й" and "е" + U+0308 into "ё"; acute accents stay combining.
  const words = out.split(/(\s+|-)/);
  out = words
    .map((w) => ((w.match(RU_VOWEL) ?? []).length <= 1 || /[ёЁ]/.test(w) ? w.replaceAll("́", "") : w))
    .join("");
  return out;
}

const inScript = (course: CourseId, s: string) =>
  course === "ru" ? /^[\p{Script=Cyrillic}́̀ -]+$/u.test(s) : /^[a-zăâîșțA-ZĂÂÎȘȚ -]+$/u.test(s.normalize("NFC"));

/** Whether a headword is usable as a course lemma (script, no pre-reform spelling). */
export function validHeadword(course: CourseId, word: string): boolean {
  if (!inScript(course, word)) return false;
  if (word !== word.toLowerCase()) return false; // names and abbreviations (И, ПО)
  if (course === "ru" && /[ѣіѳѵ]|ъ$/u.test(word)) return false;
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
  return (e.forms ?? []).filter((f) => f.form && f.form !== "-" && !(f.tags ?? []).some((t) => SKIP_TAGS.has(t)) && inScript(course, f.form));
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

function finder(course: CourseId, e: KEntry, tableOnly = true) {
  const forms = allForms(course, e).filter((f) => !tableOnly || f.source === "declension" || f.source === "conjugation" || f.source === "inflection");
  return (want: string[], not: string[] = []) => {
    const f = forms.find((x) => want.every((t) => x.tags?.includes(t)) && !not.some((t) => x.tags?.includes(t)));
    return f ? (course === "ru" ? cleanRu(f.form) : f.form.normalize("NFC")) : null;
  };
}

const CASES = [
  ["nom", "nominative"],
  ["gen", "genitive"],
  ["dat", "dative"],
  ["acc", "accusative"],
  ["ins", "instrumental"],
  ["prep", "prepositional"],
] as const;
const PERSONS = [
  ["sg1", "first-person", "singular"],
  ["sg2", "second-person", "singular"],
  ["sg3", "third-person", "singular"],
  ["pl1", "first-person", "plural"],
  ["pl2", "second-person", "plural"],
  ["pl3", "third-person", "plural"],
] as const;

function all<T extends Record<string, string | null>>(o: T): { [K in keyof T]: string } | null {
  return Object.values(o).every((v) => v) ? (o as { [K in keyof T]: string }) : null;
}

function ruNoun(e: KEntry): Forms | null {
  const find = finder("ru", e);
  const tags = e.forms?.find((f) => f.tags?.includes("canonical"))?.tags ?? [];
  const head = e.head_templates?.[0]?.expansion ?? "";
  // The headword says "m anim" / "m inan"; when it lists both (ви́рус "m inan or m anim"), the first is the usual one.
  // The canonical form's tags are often missing or list both.
  const anim = head.match(/\b(?:m|f|n)\s+(anim|inan)\b/)?.[1];
  const animate = anim ? anim === "anim" : tags.includes("animate") && !tags.includes("inanimate");
  const caseSet = (num: string) =>
    all(Object.fromEntries(CASES.map(([k, c]) => [k, find([c, num], c === "accusative" ? [animate ? "inanimate" : "animate"] : [])])) as Record<(typeof CASES)[number][0], string | null>);
  const singular = caseSet("singular");
  const plural = caseSet("plural");
  if (!singular && !plural) return null;
  const m = tags.includes("masculine") || / m\b/.test(head);
  const f = tags.includes("feminine") || / f\b/.test(head);
  const gender = m && f ? "common" : m ? "m" : f ? "f" : tags.includes("neuter") || / n\b/.test(head) ? "n" : null;
  if (!gender) return null;
  return { kind: "ru-noun", gender, animate, indeclinable: /indecl/.test(head), singular, plural };
}

/**
 * Wiktionary often lists several aspect partners (ви́деть: зави́деть, уви́деть; узна́ть: знать, узнава́ть), in no useful order.
 * - A по- perfective pairs with the plain verb (поговори́ть → говори́ть, not погова́ривать).
 * - Another perfective prefers its own secondary imperfective (узна́ть → узнава́ть, not знать).
 * - An imperfective prefers a prefixed form of itself (сиде́ть → посиде́ть, not сесть).
 * Among the rest the most frequent wins (уви́деть over зави́деть).
 */
// Suppletive pairs the rules below cannot see.
// null: Wiktionary's partner is archaic (полага́ть "suppose" has no perfective; положи́ть belongs to класть).
const RU_PARTNERS: Record<string, string | null> = { говорить: "сказа́ть", класть: "положи́ть", положить: "класть", ловить: "пойма́ть", полагать: null, носить: null, помнить: null, обожать: null, погодить: null, приготовить: "гото́вить", съесть: "есть", сходить: "ходи́ть", стирать: "постира́ть", ценить: "оцени́ть", посадить: "сажа́ть", уважать: null, повторить: "повторя́ть", поделать: null, творить: "сотвори́ть" };

function pickPartner(e: KEntry, aspect: string, candidates: string[], popularity: (word: string) => number): string | null {
  const lemma = key("ru", e.word);
  if (lemma in RU_PARTNERS) return RU_PARTNERS[lemma];
  if (candidates.length <= 1) return candidates[0] ?? null;
  const k = (c: string) => key("ru", c);
  const prefer = (test: (c: string) => boolean) => (candidates.some(test) ? candidates.filter(test) : null);
  const pool =
    aspect === "pf"
      ? (lemma.startsWith("по") ? prefer((c) => k(c) === lemma.slice(2)) : null) ?? prefer((c) => k(c).startsWith(lemma.slice(0, 2))) ?? candidates
      : (prefer((c) => k(c).endsWith(lemma)) ?? candidates);
  return pool.reduce((best, c) => (popularity(c) > popularity(best) ? c : best));
}

function ruVerb(e: KEntry, popularity: (word: string) => number): Forms | null {
  const find = finder("ru", e);
  // Aspect from the headline ("взять • (vzjatʹ) pf (imperfective брать)"); "impf or pf" = both.
  const headline = e.head_templates?.[0]?.expansion ?? "";
  const asp = headline.match(/\)\s+(impf or pf|pf or impf|both|impf|pf)\b/)?.[1];
  if (!asp) return null;
  const aspect = asp === "impf" ? "impf" : asp === "pf" ? "pf" : "both";
  const persons = (tense: string) =>
    all(Object.fromEntries(PERSONS.map(([k, p, n]) => [k, find([tense, p, n])])) as Record<(typeof PERSONS)[number][0], string | null>);
  let nonPast = aspect === "pf" ? persons("future") : persons("present");
  // быть has no personal present forms (есть throughout); the course shows its future instead.
  if (nonPast && new Set(Object.values(nonPast)).size === 1) nonPast = persons("future");
  if (nonPast && Object.values(nonPast).some((v) => v.includes(" "))) nonPast = null;
  const past = all({ m: find(["past", "masculine", "singular"]), f: find(["past", "feminine", "singular"]), n: find(["past", "neuter", "singular"]), pl: find(["past", "plural"]) });
  if (!nonPast || !past) return null;
  const imperative = all({ sg: find(["imperative", "second-person", "singular"], ["negative"]), pl: find(["imperative", "second-person", "plural"], ["negative"]) });
  const partnerTag = aspect === "pf" ? "imperfective" : "perfective";
  const partner = aspect === "both" ? null : pickPartner(e, aspect, allForms("ru", e).filter((f) => !f.source && f.tags?.includes(partnerTag) && !f.tags.includes("canonical")).map((f) => f.form), popularity);
  return { kind: "ru-verb", aspect, aspectPartner: partner && cleanRu(partner), government: null, nonPast, past, imperative };
}

function ruAdj(e: KEntry): Forms | null {
  const find = finder("ru", e);
  const head = finder("ru", e, false);
  const long = all({
    m: find(["masculine", "nominative"], ["short-form"]),
    f: find(["feminine", "nominative"], ["short-form"]),
    n: find(["neuter", "nominative"], ["short-form"]),
    pl: find(["nominative", "plural"], ["short-form"]),
  });
  if (!long) return null;
  const short = all({ m: find(["short-form", "masculine"]), f: find(["short-form", "feminine"]), n: find(["short-form", "neuter"]), pl: find(["short-form", "plural"]) });
  const comp = head(["comparative"]);
  const comparative = comp && !comp.includes(" ") ? cleanRu(comp.replace(/\([^)]*\)/g, "")) : null;
  return { kind: "ru-adj", long, short, comparative };
}

const RO_IRREGULAR = new Set(["fi", "avea", "vrea", "lua", "da", "sta", "bea", "mânca", "ști", "usca", "continua", "voi"]);

/** Generated tables sometimes drop the comma below in a final -ți/-ști (insisti, indiferenti); no 2nd-person or masculine plural form ends in a plain -ti. */
const roFinalT = (f: string | null) => f?.replace(/sti$/, "ști").replace(/([^ș])ti$/, "$1ți") ?? null;

function roNoun(e: KEntry): Forms | null {
  const raw = finder("ro", e);
  // A few Wiktionary tables hold a bare ending where the articled form belongs (avocat: "ul", "ului").
  // ... and tables of nouns in -u double the u (rău, indiciu: "indiciuul", "indiciuului").
  const ending = (f: string | null) =>
    f && /^(ul|ului|ei|a|le|lor)$/.test(f) && !e.word.startsWith(f) ? e.word.replace(/ă$/, "") + f : f && /u$/.test(e.word) ? f.replace(/uu(l|lui)$/, "u$1") : f;
  const find = (...args: Parameters<typeof raw>) => ending(raw(...args));
  const head = e.head_templates?.[0]?.expansion ?? "";
  const g = head.slice(e.word.length).match(/^\s+(m|f|n)\b/)?.[1] as "m" | "f" | "n" | undefined;
  // Uncountable nouns (pace) have tables without number tags.
  const sgForm = (tags: string[]) => find([...tags, "singular"]) ?? find(tags, ["plural"]);
  const sg = sgForm(["nominative", "indefinite"]);
  const sgDef = sgForm(["nominative", "definite"]);
  const genDatSgDef = sgForm(["genitive", "definite"]);
  if (!g || !sg || !sgDef || !genDatSgDef) return null;
  const forms = {
    kind: "ro-noun" as const,
    gender: g,
    sgIndef: `${g === "f" ? "o" : "un"} ${sg}`,
    sgDef,
    plIndef: find(["nominative", "indefinite", "plural"]),
    plDef: find(["nominative", "definite", "plural"]),
    genDatSgDef,
    genDatPlDef: find(["genitive", "definite", "plural"]),
  };
  // Many generated tables contradict the headword's plural (hotel: hotele vs hoteluri, aventură: aventure
  // vs aventuri). The headword is edited by hand, so rebuild the plural forms from it.
  const headPl = (e.forms ?? []).filter((f) => f.tags?.length === 1 && f.tags[0] === "plural").map((f) => f.form.normalize("NFC"));
  const pl = headPl.length === 1 && /^[a-zăâîșț-]+$/.test(headPl[0]) ? headPl[0] : null;
  if (pl && forms.plIndef && pl !== forms.plIndef) {
    forms.plIndef = pl;
    forms.plDef = g === "m" && pl.endsWith("i") ? `${pl}i` : `${pl}le`;
    forms.genDatPlDef = `${pl}lor`;
    if (g === "f") forms.genDatSgDef = /uri$/.test(pl) && !/ură$/.test(sg) ? `${sg.replace(/ă$/, "")}ei` : /ii$/.test(pl) ? `${pl.slice(0, -1)}ei` : `${pl}i`;
  }
  return forms;
}

function roVerb(e: KEntry): Forms | null {
  const find = finder("ro", e);
  const meta = (e.forms ?? []).filter((f) => f.tags?.includes("table-tags") || f.tags?.includes("inflection-template")).map((f) => f.form);
  const num = meta.join(" ").match(/conjugation-(\d)/)?.[1];
  const tpl = meta.join(" ");
  const present = all(Object.fromEntries(PERSONS.map(([k, p, n]) => [k, k === "sg2" ? roFinalT(find(["indicative", "present", p, n])) : find(["indicative", "present", p, n])])) as Record<(typeof PERSONS)[number][0], string | null>);
  // The group follows the present table actually used: some verbs have a second, rare -ez/-esc table (îndrepta).
  const sg1 = present?.sg1 ?? "";
  const group = RO_IRREGULAR.has(e.word)
    ? "irregular"
    : /ez$/.test(sg1) && /-ez\b/.test(tpl)
      ? "I-ez"
      : /esc$/.test(sg1) && /-esc\b/.test(tpl)
        ? "IV-esc"
        : /ăsc$/.test(sg1) && /-ăsc\b/.test(tpl)
          ? "IV-ăsc"
          : num
            ? (["I", "II", "III", "IV"] as const)[Number(num) - 1]
            : null;
  const infinitive = find(["infinitive"]);
  const conjunctive3 = find(["subjunctive", "present", "third-person", "singular"]);
  const participle = find(["participle", "past"]);
  if (!group || !present || !infinitive || !conjunctive3 || !participle) return null;
  const imperative = all({ sg: find(["imperative", "second-person", "singular"], ["negative"]), pl: find(["imperative", "second-person", "plural"], ["negative"]) });
  return { kind: "ro-verb", infinitive, group, present, conjunctive3, participle, imperative };
}

function roAdj(e: KEntry): Forms | null {
  const find = finder("ro", e);
  const head = finder("ro", e, false);
  const forms = all({
    mSg: find(["indefinite", "masculine", "singular"]) ?? e.word,
    fSg: find(["indefinite", "feminine", "singular"]) ?? head(["feminine", "singular"]),
    mPl: roFinalT(find(["indefinite", "masculine", "plural"]) ?? head(["masculine", "plural"])),
    fPl: find(["indefinite", "feminine", "plural"]) ?? head(["feminine", "plural"]),
  });
  return forms ? { kind: "ro-adj", ...forms } : null;
}

/** The entry's inflection table in the course format; null if it has none (or an incomplete one). */
/** `popularity` ranks candidate words (used to choose among several Russian aspect partners). */
export function convertForms(course: CourseId, pos: Pos, e: KEntry, popularity: (word: string) => number = () => 0): Forms | null {
  if (pos === "noun") return course === "ru" ? ruNoun(e) : roNoun(e);
  if (pos === "verb") return course === "ru" ? ruVerb(e, popularity) : roVerb(e);
  if (pos === "adj") return course === "ru" ? ruAdj(e) : roAdj(e);
  return { kind: "none" };
}
