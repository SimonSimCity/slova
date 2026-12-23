// Romanian in the pipeline: Wiktionary's tables, spelling checks, articled and clitic forms, ordinals.

import type { Forms } from "../../content/schema.ts";
import { all, finder, key, PERSONS, type KEntry } from "../core/wiktionary.ts";
import type { Dict, LanguageTools } from "./types.ts";

// ---------- inflection tables ----------

const nfc = (s: string) => s.normalize("NFC");

const RO_IRREGULAR = new Set(["fi", "avea", "vrea", "lua", "da", "sta", "bea", "mânca", "ști", "usca", "continua", "voi"]);

/** Generated tables sometimes drop the comma below in a final -ți/-ști (insisti, indiferenti); no 2nd-person or masculine plural form ends in a plain -ti. */
const roFinalT = (f: string | null) => f?.replace(/sti$/, "ști").replace(/([^ș])ti$/, "$1ți") ?? null;

function roNoun(e: KEntry): Forms | null {
  const raw = finder("ro", e, nfc);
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
  const find = finder("ro", e, nfc);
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
  const find = finder("ro", e, nfc);
  const head = finder("ro", e, nfc, false);
  const forms = all({
    mSg: find(["indefinite", "masculine", "singular"]) ?? e.word,
    fSg: find(["indefinite", "feminine", "singular"]) ?? head(["feminine", "singular"]),
    mPl: roFinalT(find(["indefinite", "masculine", "plural"]) ?? head(["masculine", "plural"])),
    fPl: find(["indefinite", "feminine", "plural"]) ?? head(["feminine", "plural"]),
  });
  return forms ? { kind: "ro-adj", ...forms } : null;
}

// ---------- spelling ----------

/** Romanian spelling problems. */
function checkRoSpelling(text: string): string[] {
  const issues: string[] = [];
  if (/[şţŞŢ]/.test(text)) issues.push("cedilla ş/ţ instead of comma-below ș/ț");
  for (const w of text.match(/\p{L}+/gu) ?? []) {
    const lower = w.toLowerCase();
    // â at the start or end of a word is always wrong; î inside a word is wrong except after a prefix (neînțeles, reîncepe).
    if (/^â|â$/.test(lower)) issues.push(`"${w}": â at word boundary, should be î`);
    if (/.î./.test(lower) && !/^(ne|re|de|pre|dez|sub|supra|bine|rău|semi)î/.test(lower)) issues.push(`"${w}": î inside a word, should usually be â`);
    if (lower === "sînt" || lower.startsWith("sîntem") || lower.startsWith("sînteți")) issues.push(`"${w}": old spelling, use sunt/suntem/sunteți`);
  }
  return issues;
}

// Romanian clitics and enclitic articles that Wiktionary's tables do not spell out on their own.
const RO_CLITICS = new Set(["mi", "ți", "i", "ne", "vă", "le", "l", "o", "s", "m", "te", "se", "mă", "îl", "îi", "nu", "și", "să", "n", "într", "dintr", "printr"]);
const RO_ARTICLES = ["urilor", "urile", "ului", "ilor", "ile", "lor", "lui", "ul", "le", "ii", "a", "i", "l"];

/** Romanian word not in the dictionary as written: hyphen compounds (sună-mă, avut-o) and articled nouns (liftul, plecarea). */
function roKnown(dict: Dict, w: string): boolean {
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

// ---------- vocabulary ----------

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

/** The four agreeing forms of a Romanian past participle ending in -t or -s. */
const roParticipleForms = (p: string) => [p, `${p}ă`, `${p.slice(0, -1)}${p.endsWith("t") ? "ți" : "și"}`, `${p}e`];

/** Short forms of Romanian words before a hyphen: într-un, dintr-o, așteptându-l. */
const RO_HYPHEN_PARTS: Record<string, string> = { într: "în", dintr: "din", printr: "prin" };

export const ro: LanguageTools = {
  written: nfc,
  convertForms: (pos, e) => (pos === "noun" ? roNoun(e) : pos === "verb" ? roVerb(e) : roAdj(e)),
  // A bare infinitive (adresa, masa, lista) is spelled like the definite form of a noun (adresa "the address"), and the
  // noun is by far the more common reading.
  noHeadwordBonus: ["verb"],

  typoHint: "diacritics?",
  oneLetterWords: /^[oaeiș]$/u,
  knownForm: roKnown,
  checkEntry(e, { forms, err, warn }) {
    if (e.stressed !== null) err("stressed must be null for Romanian");
    for (const t of [e.lemma, ...forms, ...e.examples.map((x) => x.text)]) for (const msg of checkRoSpelling(t)) (msg.startsWith("cedilla") ? err : warn)(msg);
  },
  textIssues(t, { errors, warnings }) {
    for (const x of [...t.sentences, ...t.mixed]) for (const msg of checkRoSpelling(x)) (msg.startsWith("cedilla") ? errors : warnings).push(msg);
  },

  // Past participles agree like adjectives: format, formată, formați, formate.
  impliedForms: (f: Forms) => (f.kind === "ro-verb" && /[ts]$/.test(f.participle) ? roParticipleForms(f.participle) : []),
  // Ordinals are built from the numbers (al doilea / a doua, al treilea / a treia).
  ordinals: RO_ORDINALS,
  // Clitic clusters count by their parts, a part of one letter being a clitic.
  cliticParts: (w) =>
    w
      .split("-")
      .filter((p) => p.length > 1)
      .map((p) => RO_HYPHEN_PARTS[key("ro", p)] ?? (/(ând|ind)u$/.test(p) ? p.slice(0, -1) : p)),
  // Unknown words of one or two letters are clitics (mi, ți, l).
  clitic: (w) => w.length <= 2,
  // Infinitives come with "a".
  hintWord: (hint) => hint.replace(/^a /, ""),

  drillForms: {
    noun: "sgIndef, sgDef, plIndef, plDef, genDatSgDef, genDatPlDef (filter: gender m/f/n)",
    verb: "present.sg1|sg2|sg3|pl1|pl2|pl3, conjunctive3, participle, imperative.sg|pl (filter: group I, I-ez, II, III, IV, IV-esc, IV-ăsc, irregular)",
    adj: "mSg, fSg, mPl, fPl",
  },
  searchNote: "",
};
