// Entry checks shared by the validator and the job runner.

import fs from "node:fs";
import path from "node:path";
import { entrySchemaFor, LEVELS, type CourseId, type Level, type WordEntry } from "../../content/schema.ts";
import { buildDir, wordId } from "../lib.ts";
import { checkRoSpelling, checkRuStress, foreignLettersInEnglish, mixedScriptWords, ruWords, stripStress } from "../text.ts";
import { cleanRu, key } from "./wiktionary.ts";

export type Issue = { id: string; msg: string };

/** All target-language strings of an entry's forms, flattened. */
export function formStrings(forms: unknown): string[] {
  if (typeof forms === "string") return [forms];
  if (forms && typeof forms === "object") {
    return Object.entries(forms).flatMap(([k, v]) => (["kind", "gender", "aspect", "group", "government"].includes(k) ? [] : formStrings(v)));
  }
  return [];
}

const EXPECTED_FORMS: Record<string, string> = { noun: "noun", verb: "verb", adj: "adj" };

// ---------- Wiktionary spelling dictionary (content/build/<course>/dict.tsv) ----------

const dicts = new Map<CourseId, Map<string, string[]> | null>();
export function dictFor(course: CourseId) {
  if (!dicts.has(course)) {
    const file = path.join(buildDir(course), "dict.tsv");
    dicts.set(
      course,
      fs.existsSync(file) ? new Map(fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => l.split("\t")).map(([k, v]) => [k, v.split("|")])) : null,
    );
  }
  return dicts.get(course)!;
}

const RU_STRESS_KNOWN = (w: string) => /́|ё/.test(w) || (w.match(/[аеёиоуыэюя]/g) ?? []).length <= 1;

// Romanian clitics and enclitic articles that Wiktionary's tables do not spell out on their own.
const RO_CLITICS = new Set(["mi", "ți", "i", "ne", "vă", "le", "l", "o", "s", "m", "te", "se", "mă", "îl", "îi", "nu", "și", "să", "n", "într", "dintr", "printr"]);
const RO_ARTICLES = ["urilor", "urile", "ului", "ilor", "ile", "lor", "lui", "ul", "le", "ii", "a", "i", "l"];

/** Romanian word not in the dictionary as written: hyphen compounds (sună-mă, avut-o) and articled nouns (liftul, plecarea). */
function roKnown(dict: Map<string, string[]>, w: string): boolean {
  const has = (s: string) => dict.has(key("ro", s)) || RO_CLITICS.has(s.toLowerCase());
  if (has(w)) return true;
  // A gerund before a clitic takes -u: gândindu-ne, așteptându-l.
  if (/(ând|ind)u$/.test(w) && has(w.slice(0, -1))) return true;
  // Past participles agree like adjectives; Wiktionary often lists only the masculine (mutat → mutată, mutați, mutate).
  const participle = w.match(/^(.+[ts])(ă|e)$/) ?? w.match(/^(.+)(ți|și)$/);
  if (participle && has(participle[2] === "ți" ? `${participle[1]}t` : participle[2] === "și" ? `${participle[1]}s` : participle[1])) return true;
  if (w.includes("-")) return w.split("-").every((p) => !p || roKnown(dict, p));
  return RO_ARTICLES.some((a) => w.length > a.length + 2 && w.endsWith(a) && (has(w.slice(0, -a.length)) || has(w.slice(0, -a.length) + "e") || has(w.slice(0, -a.length) + "ă")));
}

/** Words of a sentence that Wiktionary does not know, or (Russian) whose stress Wiktionary gives differently. */
export function dictionaryIssues(course: CourseId, text: string): { unknown: string[]; stress: string[] } {
  const dict = dictFor(course);
  const out = { unknown: [] as string[], stress: [] as string[] };
  if (!dict) return out;
  for (const w of text.match(/[\p{L}́]+(?:-[\p{L}́]+)*/gu) ?? []) {
    if (w[0] !== w[0].toLowerCase()) continue; // names, and sentence starts (too many names among them)
    const variants = dict.get(key(course, w));
    if (!variants) {
      // Regular Russian comparatives (холодне́е) are missing from Wiktionary's tables: accept them for known adjectives.
      const ruComparative = course === "ru" && /ее$/.test(key(course, w)) && ["ый", "ий", "ой"].some((e) => dict.has(key(course, w).slice(0, -2) + e));
      if (!(course === "ro" && roKnown(dict, w)) && !ruComparative) out.unknown.push(w);
      continue;
    }
    if (course !== "ru") continue;
    const written = cleanRu(w);
    const known = variants.filter(RU_STRESS_KNOWN);
    // A comparative in -е́е can share its letters with a neuter adjective form (свеже́е / све́жее).
    const comparative = written.endsWith("е́е") && ["ый", "ий"].some((e) => dict.has(key(course, w).slice(0, -2) + e));
    if (known.length && RU_STRESS_KNOWN(written) && !known.includes(written) && !comparative) out.stress.push(`"${w}" (Wiktionary: ${known.join(", ")})`);
  }
  return out;
}

// ---------- entry checks ----------

export function checkEntry(course: CourseId, e: WordEntry, errors: Issue[], warnings: Issue[]) {
  const err = (msg: string) => errors.push({ id: e.id ?? e.lemma, msg });
  const warn = (msg: string) => warnings.push({ id: e.id ?? e.lemma, msg });

  const parsed = entrySchemaFor(course).safeParse(e);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 3)) err(`schema: ${issue.path.join(".")}: ${issue.message}`);
    return;
  }
  if (e.id !== wordId(course, e.lemma, e.pos)) err(`id "${e.id}" does not match lemma and pos`);

  // Structure
  const levels = e.examples.map((x) => x.level).join(",");
  if (levels !== "A1,A2,B1") err(`examples should be A1,A2,B1 in that order, got ${levels || "none"}`);
  if (e.translations.length < 1 || e.translations.length > 4) err(`${e.translations.length} translations (want 1-4)`);
  if (e.tags.length < 1 || e.tags.length > 3) err(`${e.tags.length} tags (want 1-3)`);
  const want = EXPECTED_FORMS[e.pos];
  const kind = e.forms.kind;
  if (want && kind !== `${course}-${want}` && !(e.pos === "adj" && kind === "none")) err(`pos ${e.pos} but forms are "${kind}"`);
  if (!want && kind !== "none") err(`pos ${e.pos} should have forms "none", got "${kind}"`);
  if (e.explanation.length < 40 || e.explanation.length > 600) warn(`explanation is ${e.explanation.length} characters`);
  if (!e.pronunciation.ipa) err("IPA missing");
  for (const t of [...e.translations, ...e.examples.map((x) => x.en)]) if (foreignLettersInEnglish(course, t)) warn(`English text contains ${course} letters: "${t}"`);

  // Headword appears in each example (in some form)
  const known = new Set([e.lemma, ...formStrings(e.forms)].flatMap((f) => key(course, f).split(/\s+/)).filter((w) => w.length > 1 || f1(w)));
  const stem = key(course, e.lemma).slice(0, Math.max(3, e.lemma.length - 3));
  // Pronouns, numerals and determiners inflect irregularly (я → мне, два → две, cel → cea) and have no form table,
  // so the check would only produce false alarms.
  if (!["pron", "num", "det"].includes(e.pos)) {
    for (const ex of e.examples) {
      const whole = (key(course, ex.text).match(/[\p{L}-]+/gu) ?? []) as string[];
      const words = [...whole, ...whole.flatMap((w) => (w.includes("-") ? w.split("-") : []))]; // iartă-mă, leagă-ți
      const lemmaWords = key(course, e.lemma).split(/\s+/);
      const hit = lemmaWords.length > 1 ? key(course, ex.text).includes(lemmaWords[0]) : words.some((w) => known.has(w) || w.startsWith(stem));
      if (!hit) warn(`${ex.level} example may not contain the headword: "${ex.text}"`);
    }
  }

  // Spelling against Wiktionary
  for (const ex of e.examples) {
    const { unknown, stress } = dictionaryIssues(course, ex.text);
    if (unknown.length) warn(`${ex.level} example: words not in Wiktionary (typo? ${course === "ro" ? "diacritics?" : "ё?"}): ${unknown.join(", ")}`);
    for (const s of stress) err(`${ex.level} example: stress of ${s}`);
  }

  if (course === "ru") {
    if (e.lemma.includes("́")) err("lemma contains a stress mark");
    if (!e.stressed) err("stressed form missing");
    else if (stripStress(e.stressed) !== e.lemma) err(`stressed "${e.stressed}" does not match lemma "${e.lemma}"`);
    const target = [e.lemma, e.stressed ?? "", ...formStrings(e.forms), ...e.examples.map((x) => x.text)];
    for (const t of target) for (const w of mixedScriptWords(t)) err(`Latin letters inside Cyrillic word "${w}"`);
    // Words Wiktionary itself writes without stress (proclitics like из-за) may stay unmarked.
    const dict = dictFor(course);
    const unmarkedInDict = (w: string) => dict?.get(key(course, w))?.some((v) => v === w.toLowerCase()) ?? false;
    for (const ex of e.examples) {
      for (const w of ruWords(ex.text)) {
        const problem = checkRuStress(w);
        if (problem && !(problem === "missing stress mark" && unmarkedInDict(w))) err(`${ex.level} example: "${w}": ${problem}`);
      }
    }
    if (e.forms.kind === "ru-verb" && e.forms.government) for (const w of ruWords(e.forms.government)) if (checkRuStress(w)) err(`government: "${w}": ${checkRuStress(w)}`);
  } else {
    if (e.stressed !== null) err("stressed must be null for Romanian");
    for (const t of [e.lemma, ...formStrings(e.forms), ...e.examples.map((x) => x.text)]) for (const msg of checkRoSpelling(t)) (msg.startsWith("cedilla") ? err : warn)(msg);
  }
}

/** Single-letter words that are real words and may count as a form (Russian в/с/к/я, Romanian o/a/e). */
const f1 = (w: string) => /^[вскяоаеиу]$/u.test(w) || /^[oaeiș]$/u.test(w);

/** Checks a list of entries, including duplicates across entries. */
export function checkEntries(course: CourseId, entries: WordEntry[]) {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const ids = new Map<string, number>();
  const sentences = new Map<string, string>();
  for (const e of entries) {
    ids.set(e.id, (ids.get(e.id) ?? 0) + 1);
    checkEntry(course, e, errors, warnings);
    for (const ex of e.examples ?? []) {
      const k = key(course, ex.text);
      const other = sentences.get(k);
      if (other) warnings.push({ id: e.id, msg: `example also used in ${other}: "${ex.text}"` });
      else sentences.set(k, e.id);
    }
  }
  for (const [id, n] of ids) if (n > 1) errors.push({ id, msg: `id used ${n} times` });
  const perLevel = Object.fromEntries(LEVELS.map((l) => [l, 0])) as Record<Level, number>;
  for (const e of entries) if (e.level in perLevel) perLevel[e.level]++;
  return { errors, warnings, perLevel };
}

export function printIssues(errors: Issue[], warnings: Issue[], verbose: boolean) {
  const show = (label: string, list: Issue[]) => {
    for (const i of verbose ? list : list.slice(0, 25)) console.log(`  ${label} ${i.id}: ${i.msg}`);
    if (!verbose && list.length > 25) console.log(`  … ${list.length - 25} more (use --verbose)`);
  };
  show("ERROR", errors);
  show("warn ", warnings);
}
