// Text rules for the target languages: normalisation and the checks the validator runs.

import type { CourseId } from "../content/schema.ts";

export const STRESS = "́";

const CEDILLA_TO_COMMA: Record<string, string> = { "ş": "ș", "ţ": "ț", "Ş": "Ș", "Ţ": "Ț" };

/** NFC; Romanian cedilla letters → comma-below letters. Keeps Russian stress marks. */
export function normalizeText(course: CourseId, s: string): string {
  // NFC would fold "е" + U+0301 into nothing (no precomposed form) but would fold "и" + U+0306 into "й", which we want.
  let out = s.normalize("NFC");
  if (course === "ro") out = out.replace(/[şţŞŢ]/g, (c) => CEDILLA_TO_COMMA[c]);
  return out;
}

export const stripStress = (s: string) => s.replaceAll(STRESS, "");

const RU_VOWELS = "аеёиоуыэюяАЕЁИОУЫЭЮЯ";

/** Problems with Russian stress marks in a single word, or null if fine. */
export function checkRuStress(word: string): string | null {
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
export const ruWords = (text: string) => text.match(/[\p{Script=Cyrillic}́]+(?:-[\p{Script=Cyrillic}́]+)*/gu) ?? [];

/** Words that mix Cyrillic with Latin letters (look-alike characters such as Latin "a" in "мaма"). */
export function mixedScriptWords(text: string): string[] {
  const words = text.match(/[\p{L}́]+/gu) ?? [];
  return words.filter((w) => /\p{Script=Cyrillic}/u.test(w) && /\p{Script=Latin}/u.test(w));
}

/** Romanian spelling problems. */
export function checkRoSpelling(text: string): string[] {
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

/** Letters that belong to the target language rather than English (catches untranslated text in English fields). */
export function foreignLettersInEnglish(course: CourseId, text: string): boolean {
  if (course === "ru") return /\p{Script=Cyrillic}/u.test(text);
  return /[ăâîșțşţĂÂÎȘȚ]/.test(text);
}
