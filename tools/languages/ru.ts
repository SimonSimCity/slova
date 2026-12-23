// Russian in the pipeline: Wiktionary's tables, stress marks checked against Wiktionary, regular comparatives.

import type { Forms } from "../../content/schema.ts";
import { all, allForms, CASES, finder, key, PERSONS, type KEntry } from "../core/wiktionary.ts";
import { mixedScriptWords, STRESS, stripStress } from "../text.ts";
import type { Dict, LanguageTools } from "./types.ts";

// ---------- inflection tables ----------

const RU_VOWEL = /[аеёиоуыэюя]/giu;

/** Russian form as the course writes it: acute only, none on one-syllable words or words with ё. */
function cleanRu(s: string): string {
  let out = s.normalize("NFD").replace(/̀/g, "").normalize("NFC");
  // NFC turns "и" + U+0306 back into "й" and "е" + U+0308 into "ё"; acute accents stay combining.
  const words = out.split(/(\s+|-)/);
  out = words
    .map((w) => ((w.match(RU_VOWEL) ?? []).length <= 1 || /[ёЁ]/.test(w) ? w.replaceAll("́", "") : w))
    .join("");
  return out;
}

function ruNoun(e: KEntry): Forms | null {
  const find = finder("ru", e, cleanRu);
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
  const find = finder("ru", e, cleanRu);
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
  const find = finder("ru", e, cleanRu);
  const head = finder("ru", e, cleanRu, false);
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

// ---------- stress ----------

const RU_VOWELS = "аеёиоуыэюяАЕЁИОУЫЭЮЯ";

/** Problems with Russian stress marks in a single word, or null if fine. */
function checkRuStress(word: string): string | null {
  const vowels = [...word].filter((c) => RU_VOWELS.includes(c)).length;
  const marks = [...word].filter((c) => c === STRESS).length;
  const hasYo = /[ёЁ]/.test(word);
  // Hyphenated words may carry a stress in each part, as Wiktionary writes them (ко́е-каки́е).
  if (marks > 1 && word.includes("-")) return word.split("-").map((p) => checkRuStress(p)).find((p) => p && p !== "missing stress mark") ?? null;
  if (marks > 1) return "more than one stress mark";
  if (marks === 1) {
    const i = word.indexOf(STRESS);
    if (i === 0 || !RU_VOWELS.includes(word[i - 1])) return "stress mark not after a vowel";
    if (hasYo) return "stress mark on a word with ё";
  }
  if (marks === 0 && vowels > 1 && !hasYo) return "missing stress mark";
  return null;
}

/** Splits Russian text into words, keeping stress marks and hyphens inside words. */
const ruWords = (text: string) => text.match(/[\p{Script=Cyrillic}́]+(?:-[\p{Script=Cyrillic}́]+)*/gu) ?? [];

/** Russian words of a mixed string; endings and stems written with a hyphen (-ом, книг-) are not words. */
const ruTokens = (s: string) => (s.match(/-?[\p{Script=Cyrillic}́]+(?:-[\p{Script=Cyrillic}́]+)*-?/gu) ?? []).filter((t) => !t.startsWith("-") && !t.endsWith("-"));

const PREPOSITIONS = new Set(["за", "на", "по", "под", "из", "без", "до", "от"]);

const RU_STRESS_KNOWN = (w: string) => /́|ё/.test(w) || (w.match(/[аеёиоуыэюя]/g) ?? []).length <= 1;

/** Words Wiktionary itself writes without stress (proclitics like из-за) may stay unmarked. */
const unmarkedInDict = (dict: Dict | null, w: string) => dict?.get(key("ru", w))?.some((v) => v === w.toLowerCase()) ?? false;

export const ru: LanguageTools = {
  written: cleanRu,
  convertForms: (pos, e, popularity) => (pos === "noun" ? ruNoun(e) : pos === "verb" ? ruVerb(e, popularity) : ruAdj(e)),

  typoHint: "ё?",
  oneLetterWords: /^[вскяоаеиу]$/u,
  // Regular Russian comparatives (холодне́е) are missing from Wiktionary's tables: accept them for known adjectives.
  knownForm: (dict, w) => /ее$/.test(key("ru", w)) && ["ый", "ий", "ой"].some((e) => dict.has(key("ru", w).slice(0, -2) + e)),
  stressIssue(dict, w, variants) {
    const written = cleanRu(w);
    const known = variants.filter(RU_STRESS_KNOWN);
    // A comparative in -е́е can share its letters with a neuter adjective form (свеже́е / све́жее).
    const comparative = written.endsWith("е́е") && ["ый", "ий"].some((e) => dict.has(key("ru", w).slice(0, -2) + e));
    return known.length && RU_STRESS_KNOWN(written) && !known.includes(written) && !comparative ? `"${w}" (Wiktionary: ${known.join(", ")})` : null;
  },
  checkEntry(e, { dict, forms, err }) {
    if (e.lemma.includes("́")) err("lemma contains a stress mark");
    if (!e.stressed) err("stressed form missing");
    else if (stripStress(e.stressed) !== e.lemma) err(`stressed "${e.stressed}" does not match lemma "${e.lemma}"`);
    const target = [e.lemma, e.stressed ?? "", ...forms, ...e.examples.map((x) => x.text)];
    for (const t of target) for (const w of mixedScriptWords(t)) err(`Latin letters inside Cyrillic word "${w}"`);
    for (const ex of e.examples) {
      for (const w of ruWords(ex.text)) {
        const problem = checkRuStress(w);
        if (problem && !(problem === "missing stress mark" && unmarkedInDict(dict, w))) err(`${ex.level} example: "${w}": ${problem}`);
      }
    }
    if (e.forms.kind === "ru-verb" && e.forms.government) for (const w of ruWords(e.forms.government)) if (checkRuStress(w)) err(`government: "${w}": ${checkRuStress(w)}`);
  },
  textIssues(t, { dict, dictionaryIssues, errors, warnings }) {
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
        if (problem && !(problem === "missing stress mark" && unmarkedInDict(dict, w))) errors.push(`"${w}": ${problem}`);
      });
      for (const s of dictionaryIssues(ruTokens(x).join(" ")).stress) errors.push(`stress of ${s}`);
    }
    // Russian words in tables, hints and options are checked against Wiktionary too (English text has no Cyrillic).
    const odd = new Set(t.mixed.flatMap((x) => dictionaryIssues(ruTokens(x).join(" ")).unknown));
    if (odd.size) warnings.push(`words in tables, hints or options not in Wiktionary (typo? wrong form?): ${[...odd].join(", ")}`);
  },

  // Regular Russian comparatives (светле́е) are missing from many cards; the stress is still checked against Wiktionary.
  impliedForms: (f: Forms) => (f.kind === "ru-adj" && !f.comparative && /[ыи]й$/.test(stripStress(f.long.m)) ? [`${stripStress(f.long.m).slice(0, -2)}ее`] : []),

  government: "Russian verbs: case pattern with stress marks; else null",
  drillForms: {
    noun: "singular.nom|gen|dat|acc|ins|prep, plural.nom|gen|dat|acc|ins|prep (filter: gender m/f/n, animate true/false)",
    verb: "nonPast.sg1|sg2|sg3|pl1|pl2|pl3, past.m|f|n|pl, imperative.sg|pl (filter: aspect impf/pf)",
    adj: "long.m|f|n|pl, short.m|f|n|pl, comparative",
  },
  searchNote: " without stress marks and with ё written as е",
};
