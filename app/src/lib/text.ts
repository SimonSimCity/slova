// Text helpers for the target languages: normalising, tokenising and checking typed answers. The rules of each
// language (folded letters, particles) are in content/languages/.

import { LANGUAGES } from "../../../content/languages/index.ts";
import type { CourseId } from "../../../content/schema.ts";

const STRESS = /[́̀]/g;
export const stripStress = (s: string) => s.replace(STRESS, "");

/** The key reading-text links use: lower case, no stress marks, ё as е, Romanian comma-below letters. */
export function fold(course: CourseId, s: string): string {
  const lang = LANGUAGES[course];
  return lang.fold(lang.lower(stripStress(s.normalize("NFC"))));
}

/** fold() without diacritics, for answers typed on a keyboard without ă â î ș ț. */
export const foldLoose = (course: CourseId, s: string) => LANGUAGES[course].foldLoose(fold(course, s));

/** A word token: letters and combining marks, joined by hyphens or apostrophes (по-ру́сски, într-un, s-a). */
const WORD = /[\p{L}\p{M}]+(?:[-'’][\p{L}\p{M}]+)*/gu;

export type Token = { text: string; word: boolean };

/** Splits text into word and non-word tokens, keeping everything (for tappable text). */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(WORD)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), word: false });
    out.push({ text: m[0], word: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), word: false });
  return out;
}

export const words = (text: string) => text.match(WORD) ?? [];

/** Optimal string alignment distance (Levenshtein with transpositions). */
export function editDistance(a: string, b: string): number {
  const A = [...a];
  const B = [...b];
  const d: number[][] = Array.from({ length: A.length + 1 }, (_, i) => [i, ...Array(B.length).fill(0)]);
  for (let j = 1; j <= B.length; j++) d[0][j] = j;
  for (let i = 1; i <= A.length; i++)
    for (let j = 1; j <= B.length; j++) {
      const cost = A[i - 1] === B[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && A[i - 1] === B[j - 2] && A[i - 2] === B[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[A.length][B.length];
}

/**
 * Marks which characters of `expected` the learner got wrong (true = wrong), aligning on the folded strings.
 * Used to bold the letters to look at in the solution.
 */
export function wrongLetters(course: CourseId, expected: string, typed: string): boolean[] {
  const E = [...expected];
  // Align on folded characters, keeping a map back to the expected string's characters.
  const keep: number[] = [];
  const ef: string[] = [];
  E.forEach((c, i) => {
    const f = fold(course, c);
    if (f) {
      ef.push(f);
      keep.push(i);
    }
  });
  const tf = [...fold(course, typed)];
  const n = ef.length;
  const m = tf.length;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => [i, ...Array(m).fill(0)]);
  for (let j = 1; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ef[i - 1] === tf[j - 1] ? 0 : 1));
  const wrong = Array(E.length).fill(false);
  let i = n;
  let j = m;
  while (i > 0) {
    if (j > 0 && d[i][j] === d[i - 1][j - 1] + (ef[i - 1] === tf[j - 1] ? 0 : 1)) {
      if (ef[i - 1] !== tf[j - 1]) wrong[keep[i - 1]] = true;
      i--;
      j--;
    } else if (d[i][j] === d[i - 1][j] + 1) {
      wrong[keep[i - 1]] = true;
      i--;
    } else j--;
  }
  return wrong;
}

/** A regex for a leading particle ("o carte" → "o", "carte"); null for a language without particles. */
export const particleRe = (particles: string[] | undefined) => (particles ? new RegExp(`^(${particles.join("|")})\\s+(.+)$`) : null);

/** Splits a leading article or particle off a Romanian answer: "o carte" → ["o", "carte"], "a merge" → ["a", "merge"]. */
function splitParticle(course: CourseId, s: string): [string | null, string] {
  const m = particleRe(LANGUAGES[course].particles?.answer)?.exec(s);
  return m ? [m[1], m[2]] : [null, s];
}

const clean = (course: CourseId, s: string) =>
  fold(course, s)
    .replace(/[.,!?;:«»"“”„()…]/g, "")
    .replace(/\s+/g, " ")
    .trim();

export type Verdict = {
  /** correct: exact; letters: right apart from ё or Romanian diacritics; article: right word, wrong article; typo: one or two letters off. */
  result: "correct" | "letters" | "article" | "typo" | "wrong";
  /** The accepted answer the input was compared with (for display). */
  expected: string;
  note: string | null;
};

/**
 * Checks a typed answer against the accepted answers (the first is the canonical one).
 * Stress marks never matter; a Romanian article or "a"/"să" may be left out but must be right when given.
 */
export function checkAnswer(course: CourseId, input: string, accepted: string[]): Verdict {
  const typed = clean(course, input);
  const canonical = accepted[0];
  const articles = LANGUAGES[course].particles?.articles ?? [];
  if (!typed) return { result: "wrong", expected: canonical, note: null };
  const [tp, tw] = splitParticle(course, typed);
  let best: Verdict | null = null;
  const rank = { correct: 0, letters: 1, article: 2, typo: 3, wrong: 4 };
  const consider = (v: Verdict) => {
    if (!best || rank[v.result] < rank[best.result]) best = v;
  };
  // A wrong Romanian article ("un carte") is its own verdict, even when a bare form ("carte") is also accepted.
  const wrongArticle =
    tp &&
    articles.includes(tp) &&
    accepted.some((a) => {
      const [ep, ew] = splitParticle(course, clean(course, a));
      return ep && articles.includes(ep) && ep !== tp && foldLoose(course, ew) === foldLoose(course, tw);
    }) &&
    !accepted.some((a) => splitParticle(course, clean(course, a))[0] === tp);
  for (const a of accepted) {
    const exp = clean(course, a);
    const [ep, ew] = splitParticle(course, exp);
    if (wrongArticle && ep !== tp && !(ep && articles.includes(ep))) continue;
    const forms = new Set([exp, ew]);
    if (forms.has(typed) || (tp && ep && tp === ep && tw === ew)) {
      consider({ result: "correct", expected: a, note: LANGUAGES[course].answerNote?.(a, input) ?? null });
      continue;
    }
    if (tp && ep && tp !== ep && foldLoose(course, tw) === foldLoose(course, ew) && articles.includes(tp) && articles.includes(ep)) {
      consider({ result: "article", expected: a, note: `Right word, wrong article: ${a}` });
      continue;
    }
    const looseTyped = foldLoose(course, typed);
    if ([...forms].some((f) => foldLoose(course, f) === looseTyped || foldLoose(course, f) === foldLoose(course, tw))) {
      consider({ result: "letters", expected: a, note: `Correct. Watch the letters: ${a}` });
      continue;
    }
    const target = tp ? exp : ew;
    const len = [...target].length;
    const allowed = len <= 4 ? 0 : len <= 8 ? 1 : 2;
    const dist = Math.min(editDistance(foldLoose(course, typed), foldLoose(course, exp)), editDistance(foldLoose(course, tw), foldLoose(course, ew)));
    if (dist > 0 && dist <= allowed) consider({ result: "typo", expected: a, note: `Small typo. It's ${a}` });
  }
  return best ?? { result: "wrong", expected: canonical, note: null };
}

/** Simple Markdown subset of the lessons: **bold**, *italic*, "- " bullet lists, blank-line paragraphs. */
export type MdBlock = { kind: "p"; text: string } | { kind: "ul"; items: string[] };
export function parseMarkdown(md: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  for (const chunk of md.split(/\n\s*\n/)) {
    const lines = chunk.split("\n").filter((l) => l.trim());
    let para: string[] = [];
    let list: string[] = [];
    const flush = () => {
      if (para.length) blocks.push({ kind: "p", text: para.join(" ") });
      if (list.length) blocks.push({ kind: "ul", items: list });
      para = [];
      list = [];
    };
    for (const l of lines) {
      if (/^\s*[-•]\s+/.test(l)) {
        if (para.length) {
          blocks.push({ kind: "p", text: para.join(" ") });
          para = [];
        }
        list.push(l.replace(/^\s*[-•]\s+/, ""));
      } else {
        if (list.length) {
          blocks.push({ kind: "ul", items: list });
          list = [];
        }
        para.push(l.trim());
      }
    }
    flush();
  }
  return blocks;
}

/** Inline spans of the Markdown subset. */
export type Span = { text: string; bold?: boolean; italic?: boolean };
export function parseInline(text: string): Span[] {
  const out: Span[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ text: m[1], bold: true });
    else out.push({ text: m[2], italic: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export const countWords = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
