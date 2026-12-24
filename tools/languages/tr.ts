// Turkish in the pipeline: Wiktionary's noun tables, verb forms built by rule and checked against Wiktionary's
// conjugation table, suffixes no table lists, ordinals.

import type { Forms } from "../../content/schema.ts";
import { conjugate, ordinal, stems, verbStrings } from "../../content/languages/tr-morph.ts";
import { all, finder, key, PERSONS, type KEntry } from "../core/wiktionary.ts";
import type { Dict, LanguageTools } from "./types.ts";

const nfc = (s: string) => s.normalize("NFC");
const lower = (s: string) => nfc(s).toLocaleLowerCase("tr");

// ---------- inflection tables ----------

const CASES = [
  ["nom", "nominative"],
  ["acc", "accusative"],
  ["dat", "dative"],
  ["loc", "locative"],
  ["abl", "ablative"],
  ["gen", "genitive"],
] as const;

function trNoun(e: KEntry): Forms | null {
  const find = finder("tr", e, nfc);
  // The possessive table repeats the case tags; the plain declension is the part without "possessive".
  const cases = (num: string) =>
    all(Object.fromEntries(CASES.map(([k, c]) => [k, find([c, num], ["possessive"])])) as Record<(typeof CASES)[number][0], string | null>);
  const singular = cases("singular");
  if (!singular) return null;
  const possessive = all(Object.fromEntries(PERSONS.map(([k, p, n]) => [k, find(["nominative", "possessed-single", "possessive", p, n])])) as Record<(typeof PERSONS)[number][0], string | null>);
  return { kind: "tr-noun", singular, plural: cases("plural"), possessive };
}

/**
 * Wiktionary's Turkish conjugation tables list the right forms under shifted person tags (gelirim is tagged third
 * person), so the forms are built by rule (tr-morph.ts) and kept only if every one of them is in the table.
 */
function trVerb(e: KEntry): Forms | null {
  const conj = (e.forms ?? []).filter((f) => f.source === "conjugation");
  // The aorist from the headline (gelir), else from the table's first row (gelirim → gelir).
  const sg1 = conj.find((f) => f.tags?.includes("aorist") && /m$/.test(f.form))?.form;
  const aorist = e.forms?.find((f) => !f.source && f.tags?.includes("present") && f.tags.includes("third-person"))?.form ?? sg1?.slice(0, -2);
  if (!aorist) return null;
  const forms = conjugate(lower(e.word), lower(aorist));
  if (!forms) return null;
  const table = new Set(conj.map((f) => lower(f.form)));
  // Wiktionary writes "diyin" where TDK has "deyin": that one form is not compared.
  const compared = verbStrings(forms).filter((f) => f !== "deyin");
  if (!compared.every((f) => table.has(f.split(" ").pop()!) || table.has(f))) return null;
  return { kind: "tr-verb", government: null, ...forms };
}

// ---------- suffixes ----------

/** Case and possessive endings written after an apostrophe on a name (Ayşe'nin, İstanbul'da, Türkiye'ye). */
// Also "to be" after a name or nationality (Türk'üm, Alman'sınız, Türk'müş, Ankara'daydı).
const NAME_SUFFIX = /^(?:y?[ae]|y?[ıiuü]|n?[ıiuü]n|n?[dt][ae]n?|y?l[ae]|l[ae]r\p{L}*|[ıiuü]m|s[ıiuü]|y[ıiuü]m|d[ıiuü]r|t[ıiuü]r|ki|y?[ıiuü]z|s[ıiuü]n(?:[ıiuü]z)?|y?[dt][ıiuü][mnk]?|y?m[ıiuü]ş|y?s[ae]|y?ken)$/u;

/** A word the dictionary does not list that is a known word plus suffixes no table has (evdeyim, öğretmendir, evdeki). */
function trKnown(dict: Dict, w: string): boolean {
  const k = key("tr", w);
  return NAME_SUFFIX.test(k) || stems(k).some((s) => dict.has(s));
}

/** The question particle in its four harmony forms with personal endings, and değil with its endings. */
function particleForms(): Record<string, string[]> {
  const mi = ["mi", "mı", "mu", "mü"].flatMap((m) => {
    const v = m[1];
    return [m, `${m}y${v}m`, `${m}s${v}n`, `${m}y${v}z`, `${m}s${v}n${v}z`, `${m}d${v}r`, `${m}yd${v}`, `${m}ym${v}ş`];
  });
  const degil = ["im", "sin", "iz", "siniz", "ler", "dir", "di", "dim", "din", "dik", "diniz", "diler", "miş", "se", "ken"].map((e) => `değil${e}`);
  return { mi, değil: degil };
}

const NUMBERS = ["bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan", "yüz", "bin"];

export const tr: LanguageTools = {
  written: nfc,
  tablePos: ["noun", "verb"],
  convertForms: (pos, e) => (pos === "noun" ? trNoun(e) : pos === "verb" ? trVerb(e) : { kind: "none" }),

  typoHint: "Turkish letters (ı/i, ş, ğ, ü, ö, ç)?",
  oneLetterWords: /^o$/u,
  knownForm: trKnown,
  checkEntry(e, { err, warn }) {
    if (e.stressed !== null) err("stressed must be null for Turkish");
    // The worker may fill in a table Wiktionary lacks: it must agree with the rules.
    if (e.forms.kind === "tr-verb") {
      const rule = conjugate(e.lemma, e.forms.aorist.positive);
      if (!rule) warn(`cannot check the verb forms: is "${e.lemma}" an infinitive in -mek/-mak?`);
      else {
        const mine = verbStrings({ ...e.forms, present: fill(e.forms.present), past: fill(e.forms.past), future: fill(e.forms.future) });
        const diff = verbStrings(rule).filter((f, i) => mine[i] !== f);
        if (diff.length) warn(`verb forms differ from the regular ones (${diff.slice(0, 4).join(", ")}): check them`);
      }
    }
  },
  textIssues() {},

  // Verbs show their stem, which may soften (etmek → ederim) or lose a final vowel (başlamak → başlıyor, yemek → yiyor).
  headwordStems(e) {
    const word = key("tr", e.lemma.split(" ").pop()!);
    const plain = word.slice(0, Math.max(3, word.length - 3));
    // Nouns that drop a vowel or soften before a suffix show the stem of their accusative (oğul → oğlu → oğl-, akıl → akl-).
    if (e.forms.kind === "tr-noun") return [plain, key("tr", e.forms.singular.acc).replace(/y?[ıiuü]$/, "")];
    if (e.pos !== "verb" || !/m[ae]k$/.test(word)) return [plain];
    const stem = word.slice(0, -3);
    const out = [stem];
    if (/t$/.test(stem)) out.push(stem.slice(0, -1) + "d");
    if (/[ae]$/.test(stem)) out.push(stem.length > 2 ? stem.slice(0, -1) : stem[0] + "i");
    return out;
  },
  stems: (w) => stems(key("tr", w)),
  extraForms: particleForms(),
  ordinals: Object.fromEntries(NUMBERS.map((n) => [n, [ordinal(n)]])),
  // Endings after an apostrophe (Ayşe'nin) are split off by the tokeniser: they need no gloss.
  clitic: (w) => NAME_SUFFIX.test(key("tr", w)),

  government: "Turkish verbs: case of the object, e.g. '-e (dative)'; else null",
  drillForms: {
    noun: "singular.nom|acc|dat|loc|abl|gen, plural.(same), possessive.sg1|sg2|sg3|pl1|pl2|pl3",
    verb: "present.<person>, past.<person>, future.<person> (sg1 sg2 sg3 pl1 pl2 pl3), aorist.positive|negative, negative.present|past, imperative.sg|pl",
    adj: "(Turkish adjectives have no table)",
  },
  searchNote: " (Turkish lower case: I → ı, İ → i), without circumflexes",
};

/** Person forms with nulls filled, for comparing a worker's table with the rules. */
function fill(p: { sg1: string | null; sg2: string | null; sg3: string; pl1: string | null; pl2: string | null; pl3: string | null }) {
  return { sg1: p.sg1 ?? "", sg2: p.sg2 ?? "", sg3: p.sg3, pl1: p.pl1 ?? "", pl2: p.pl2 ?? "", pl3: p.pl3 ?? "" };
}
