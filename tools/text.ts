// Text rules for the target languages: normalisation and the script check the validator runs for all of them.
// The rules of each language are in content/languages/ and tools/languages/.

import { LANGUAGES } from "../content/languages/index.ts";
import type { CourseId } from "../content/schema.ts";

export const STRESS = "́";

/** NFC in the course's spelling (Romanian cedilla letters → comma-below letters). Keeps Russian stress marks. */
export function normalizeText(course: CourseId, s: string): string {
  // NFC would fold "е" + U+0301 into nothing (no precomposed form) but would fold "и" + U+0306 into "й", which we want.
  return LANGUAGES[course].spelling(s.normalize("NFC"));
}

export const stripStress = (s: string) => s.replaceAll(STRESS, "");

/** Words that mix Cyrillic with Latin letters (look-alike characters such as Latin "a" in "мaма"). */
export function mixedScriptWords(text: string): string[] {
  const words = text.match(/[\p{L}́]+/gu) ?? [];
  return words.filter((w) => /\p{Script=Cyrillic}/u.test(w) && /\p{Script=Latin}/u.test(w));
}
