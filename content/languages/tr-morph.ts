// Turkish morphology the course needs: vowel harmony, the regular verb forms, ordinals, and taking suffixes off a
// word that no table lists (evdeyim, evdeki). Pure code, shared by the pipeline and the app.
// Input is lower case (toLocaleLowerCase("tr")).

const VOWELS = "aeıioöuüâîû";
const isVowel = (c: string | undefined) => !!c && VOWELS.includes(c);
const lastVowel = (s: string) => [...s].reverse().find(isVowel);
const VOICELESS = "çfhkpsşt";

/** Two-way harmony vowel (a/e) after `s`. */
export function A(s: string): "a" | "e" {
  const v = lastVowel(s);
  return v && "aıouâû".includes(v) ? "a" : "e";
}

/** Four-way harmony vowel (ı/i/u/ü) after `s`; `fallback` for a stem without vowel. */
export function I(s: string, fallback: "ı" | "i" | "u" | "ü" = "i"): "ı" | "i" | "u" | "ü" {
  const v = lastVowel(s);
  if (!v) return fallback;
  if ("aıâ".includes(v)) return "ı";
  if ("ouû".includes(v)) return "u";
  if ("eiî".includes(v)) return "i";
  return "ü";
}

/** d/t after the last letter (geldi, gitti). */
const D = (s: string) => (VOICELESS.includes(s.at(-1)!) ? "t" : "d");

export type PersonForms = { sg1: string; sg2: string; sg3: string; pl1: string; pl2: string; pl3: string };

export type VerbForms = {
  present: PersonForms;
  past: PersonForms;
  future: PersonForms;
  aorist: { positive: string; negative: string };
  negative: { present: string; past: string };
  imperative: { sg: string; pl: string };
};

/**
 * The regular forms of a verb from its infinitive and its aorist (3rd person singular, which is not predictable:
 * gelir, yapar). The aorist also shows a stem that softens before a vowel (gitmek → gider → gidiyor).
 * Compound verbs (yardım etmek) conjugate their last word.
 */
export function conjugate(infinitive: string, aorist: string): VerbForms | null {
  const words = infinitive.split(" ");
  const inf = words.pop()!;
  const prefix = words.length ? words.join(" ") + " " : "";
  const aor = aorist.split(" ").pop()!;
  if (!/m[ae]k$/.test(inf)) return null;
  const stem = inf.slice(0, -3);
  if (!stem) return null;
  // Before a vowel: gitmek → gid-, etmek → ed- (the aorist shows it: gider, eder).
  const soft = /t$/.test(stem) && aor.startsWith(stem.slice(0, -1) + "d") ? stem.slice(0, -1) + "d" : stem;
  const vowelFinal = isVowel(stem.at(-1));
  // ye-, de-: the stem vowel turns into i before -yor / -yecek (yiyor, diyecek).
  const short = vowelFinal && !lastVowel(stem.slice(0, -1));

  // Present continuous: başla → başlıyor, gel → geliyor, ye → yiyor.
  const presentBase = vowelFinal ? stem.slice(0, -1) + (short ? "i" : I(stem.slice(0, -1))) + "yor" : soft + I(stem) + "yor";
  const present = { sg1: presentBase + "um", sg2: presentBase + "sun", sg3: presentBase, pl1: presentBase + "uz", pl2: presentBase + "sunuz", pl3: presentBase + "lar" };

  const pastBase = stem + D(stem) + I(stem);
  const i = I(stem);
  const past = { sg1: pastBase + "m", sg2: pastBase + "n", sg3: pastBase, pl1: pastBase + "k", pl2: pastBase + "n" + i + "z", pl3: pastBase + "l" + A(stem) + "r" };

  const a = A(stem);
  const futureBase = vowelFinal ? (short ? stem.slice(0, -1) + "iy" : stem + "y") + a + "c" + a + "k" : soft + a + "c" + a + "k";
  const fi = a === "a" ? "ı" : "i";
  const soften = futureBase.slice(0, -1) + "ğ";
  const future = { sg1: soften + fi + "m", sg2: futureBase + "s" + fi + "n", sg3: futureBase, pl1: soften + fi + "z", pl2: futureBase + "s" + fi + "n" + fi + "z", pl3: futureBase + "l" + a + "r" };

  const imperativePl = stem === "ye" ? "yiyin" : vowelFinal ? stem + "y" + I(stem) + "n" : soft + I(stem) + "n";
  const forms: VerbForms = {
    present,
    past,
    future,
    aorist: { positive: aor, negative: stem + "m" + a + "z" },
    negative: { present: stem + "m" + I(stem) + "yor", past: stem + "m" + a + "d" + I(stem + "m" + a) },
    imperative: { sg: stem, pl: imperativePl },
  };
  if (!prefix) return forms;
  const add = <T>(o: T): T => (typeof o === "string" ? ((prefix + o) as T) : (Object.fromEntries(Object.entries(o as object).map(([k, v]) => [k, add(v)])) as T));
  return add(forms);
}

/** Every string of a conjugation, for checking it against Wiktionary's table. */
export const verbStrings = (f: VerbForms): string[] => [
  ...Object.values(f.present),
  ...Object.values(f.past),
  ...Object.values(f.future),
  f.aorist.positive,
  f.aorist.negative,
  f.negative.present,
  f.negative.past,
  f.imperative.sg,
  f.imperative.pl,
];

/** Ordinal of a cardinal: bir → birinci, dört → dördüncü, altı → altıncı. */
export function ordinal(n: string): string {
  const stem = n === "dört" ? "dörd" : n;
  return stem + (isVowel(stem.at(-1)) ? "" : I(stem)) + "nc" + I(stem);
}

// Suffixes no table lists, taken off one at a time from the end: the copula and personal endings (öğretmenim,
// evdeyiz, -dir, -di, -miş, -se, -ken), -ki (evdeki), -le "with", and a few derivations a text uses with a known stem
// (-li, -siz, -lik, -ci, -ce). Each must leave at least two letters.
const SUFFIXES = [
  // Case endings, also after a possessive or participle (olduğumu, durduğunda, gelmeyeceğinden, kitabını).
  /(?:[ıiuü]n|[dt][ae]n|[dt][ae]|[ae]|y[ae]|[ıiuü]|y[ıiuü])$/,
  // ... with the n that follows a 3rd person possessive (evinden → evi); a separate pattern, so dünden is dün + den.
  /(?<=[aeıioöuü])n(?:[ıiuü]n|[dt][ae]n|[dt][ae]|[ae]|[ıiuü])$/,
  // Possessives after a vowel (arabam, arabamız) and -lArI.
  /(?<=[aeıioöuü])(?:m|n|m[ıiuü]z|n[ıiuü]z)$/,
  /l[ae]r[ıiuü]$/,
  // The 3rd person possessive after a vowel (süresi, girmesi, bürosunda → bürosu → büro).
  /(?<=[aeıioöuü])s[ıiuü]$/,
  // Verb forms on derived stems no table lists: the aorist (olabilir, oynatmaz), -(y)Abil, -(I)yor (bekleniyor),
  // and the passive or reflexive -(I)l / -(I)n (beklen → bekle).
  /(?:[ae]r|[ıiuü]r|(?<=[aeıioöuü])r|m[ae]z)$/,
  /y?[ae]bil$/,
  // The future and its participle on derived stems (yapılacak → yapıl → yap, kesilecek).
  /y?[ae]c[ae]k$/,
  /[ıiuü]?yor$/,
  /[ıiuü]?[ln]$/,
  // The verbal noun -mA (gitmemeye → gitmeme → gitme).
  /m[ae]$/,
  /(?:y?[ıiuü]m|s[ıiuü]n|y?[ıiuü]z|s[ıiuü]n[ıiuü]z|l[ae]r)$/,
  /[dt][ıiuü]r$/,
  /y?[dt][ıiuü][mnk]?$/,
  /y?m[ıiuü]ş$/,
  /y?s[ae]$/,
  /y?ken$/,
  /k[iü]$/,
  /y?l[ae]$/,
  /(?:l[ıiuü]k?|s[ıiuü]z|[cç][ıiuü]|[cç][ae])$/,
];

/** Whether a suffix's first vowel is the one vowel harmony asks for after `stem`. */
function harmonizes(stem: string, suffix: string): boolean {
  const v = [...suffix].find(isVowel);
  if (!v || !lastVowel(stem)) return true;
  return "ae".includes(v) ? v === A(stem) : v === I(stem);
}

/**
 * Shorter words a Turkish word may be built from, longest first: evdeyim → evde, öğretmendir → öğretmen,
 * evdekiler → evdeki → evde. The caller looks each one up and takes the first it knows.
 */
export function stems(word: string): string[] {
  const out: string[] = [];
  const seen = new Set([word]);
  let frontier = [word];
  for (let depth = 0; depth < 4 && frontier.length; depth++) {
    const next: string[] = [];
    for (const w of frontier)
      for (const re of SUFFIXES) {
        const m = w.match(re);
        // At least two letters must remain, except the pronoun o (odur).
        if (!m || (m.index! < 2 && w.slice(0, m.index) !== "o")) continue;
        const s = w.slice(0, m.index);
        // The suffix must follow vowel harmony (evler, not evlar); -ki, -ken and -yor do not change (yarınki, uzaktayken).
        if (!/^(?:k[iü]|y?ken|[ıiuü]?yor)$/.test(m[0]) && !harmonizes(s, m[0])) continue;
        // A k that softened before the suffix's vowel comes back (gideceğim → gidecek, çocuğu → çocuk).
        for (const c of /ğ$/.test(s) ? [s, s.slice(0, -1) + "k"] : [s]) {
          if (seen.has(c)) continue;
          seen.add(c);
          next.push(c);
        }
      }
    next.sort((a, b) => b.length - a.length);
    out.push(...next);
    frontier = next;
  }
  return out.sort((a, b) => b.length - a.length);
}
