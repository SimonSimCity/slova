// Russian: standard modern Russian, written with stress marks.

import type { Language } from "./types.ts";

const plain = (s: string) => s.replace(/[́̀]/g, "");

export const ru: Language = {
  id: "ru",
  name: "Russian",
  native: "Русский",
  ttsLang: "ru-RU",
  levelTargets: { A1: 520, A2: 980, B1: 1000 },
  frequencyUrl: "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/ru/ru_50k.txt",
  wiktionaryUrl: "https://kaikki.org/dictionary/Russian/kaikki.org-dictionary-Russian.jsonl",
  tatoeba: "rus",
  styleGuide: `Target language: Russian (standard modern Russian).

Stress marks:
- Mark the stressed vowel of every Russian word of more than one syllable with a combining acute accent (U+0301) placed directly after the vowel: "молоко́", "говори́ть". This applies to example sentences and to anything you write in Russian (government, forms).
- Words of one syllable get no mark. A word containing ё gets no mark (ё is always stressed). Always write ё where it belongs.
- Stress moves in many paradigms (рука́ → ру́ку, го́род → города́). Take the stress of each word form from the inflection tables given in the task; the checker compares every word against Wiktionary.
- In a Tatoeba sentence you add stress marks (and ё where the sentence writes е for ё) but change nothing else.

"government" (verbs only): the case pattern in Russian with stress marks, e.g. "кого́? что?", "кому́? о чём?", "куда́?"; null if the verb takes no object.

Pronunciation "simple": English-friendly respelling with the stressed syllable in capitals, showing vowel reduction as actually spoken: молоко́ → "ma-la-KO", хорошо́ → "kha-ra-SHO", что → "shto", говори́ть → "ga-va-REET'". Use "kh" for х, "zh" for ж, "sh" for ш, "shch" for щ, "ts" for ц, "ch" for ч, "y" for й, "y" before vowels for я/ё/ю/е at the start of a syllable, and an apostrophe for a soft consonant at the end of a word. Write ы as "ih" (сын → "sihn", мы → "mih").

Explanations: point out aspect (and the partner verb), case government, movable stress and the one or two forms a learner gets wrong. Learners are English speakers who know no other Slavic language.

If the task says a lemma has no inflection table, write "forms" yourself: nouns "ru-noun" with all six cases in singular and plural (accusative of animate masculine nouns and of animate plurals equals the genitive); verbs "ru-verb" ("nonPast" is the present for imperfective verbs, the simple future for perfective verbs; null for the persons of impersonal verbs like тошни́т); adjectives "ru-adj"; every form with stress marks.`,
  official: {
    coreLists: "TRKI",
    syllabus: "TRKI standards",
    testModel: "Subtests of the TRKI exams (elementary, basic, first level): vocabulary and grammar, reading, listening, writing, speaking.",
    exams: "TRKI",
  },
  stress: true,
  ownScript: true,

  lower: (s) => s.toLowerCase(),
  spelling: (s) => s,
  fold: (s) => s.replaceAll("ё", "е"),
  foldLoose: (s) => s,
  inScript: (s) => /^[\p{Script=Cyrillic}́̀ -]+$/u.test(s),
  oldSpelling: (word) => /[ѣіѳѵ]|ъ$/u.test(word),
  hasOwnLetters: (text) => /\p{Script=Cyrillic}/u.test(text),

  keyboard: ["йцукенгшщзхъ", "фывапролджэ", "ячсмитьбюё"],
  answerNote: (expected, input) => (/ё/.test(plain(expected).toLowerCase()) && !/ё/.test(input.toLowerCase()) ? `Written with ё: ${plain(expected)}` : null),
};
