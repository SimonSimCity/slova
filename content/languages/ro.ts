// Romanian: standard Romanian as used in Romania, current spelling norm of 1993.

import type { Language } from "./types.ts";

const CEDILLA_TO_COMMA: Record<string, string> = { "ş": "ș", "ţ": "ț", "Ş": "Ș", "Ţ": "Ț" };

export const ro: Language = {
  id: "ro",
  name: "Romanian",
  native: "Română",
  ttsLang: "ro-RO",
  levelTargets: { A1: 520, A2: 980, B1: 1000 },
  frequencyUrl: "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/ro/ro_50k.txt",
  wiktionaryUrl: "https://kaikki.org/dictionary/Romanian/kaikki.org-dictionary-Romanian.jsonl",
  tatoeba: "ron",
  styleGuide: `Target language: Romanian (standard Romanian as used in Romania, current spelling norm of 1993).

Spelling:
- Always write ș and ț with comma below (U+0219, U+021B; capitals U+0218, U+021A). Never use the cedilla letters ş ţ Ş Ţ.
- Use â inside words and î at the start and end of words and at the start of compound parts ("înainte", "a coborî", "neînțeles", "România", "sunt" not "sînt").
- Always use the diacritics ă â î ș ț. Many Tatoeba sentences lack diacritics or use cedillas: you may fix the spelling of a Tatoeba sentence (diacritics only); the checker accepts that. If it needs more changes, write your own sentence instead.

Pronunciation "simple": English-friendly respelling with the stressed syllable in capitals: "carte" → "KAR-teh", "ce" → "cheh", "chiar" → "kyar", "ăsta" → "UH-sta", "mulțumesc" → "mool-tsoo-MESK". Write ă as "uh" and â/î as "ih" (a sound between "i" and "u", tongue pulled back) and say so in the explanation of words where it matters.

Explanations: point out gender (especially the neuter, which is masculine in the singular and feminine in the plural), the enclitic definite article, the verb group where it matters, and where Romanian resembles Latin, Italian, French or English (memory aids) or has false friends. Learners are English speakers who may know some French, Spanish or Italian.

If the task says a lemma has no inflection table, write "forms" yourself: nouns "ro-noun" (sgIndef with "un"/"o", the other forms enclitic: "omul", "oamenii", "omului", "oamenilor"; null for forms that do not exist, so plural-only nouns like ochelari have null singular forms; replace a given table that puts plural forms in the singular slots); verbs "ro-verb" (infinitive with "a", group I, I-ez, II, III, IV, IV-esc, IV-ăsc or irregular, present without pronouns, null for the persons of impersonal verbs like plouă, conjunctive3 with "să"); adjectives "ro-adj" (masculine/feminine singular and plural).`,
  official: {
    coreLists: "Descrierea minimală",
    syllabus: "Descrierea minimală a limbii române",
    testModel: "Skills tested by the Romanian language certificates (A1-B1): reading, listening, writing and speaking, plus a vocabulary and grammar part.",
    exams: "Romanian language certificates",
  },
  stress: false,
  ownScript: false,

  lower: (s) => s.toLowerCase(),
  spelling: (s) => s.replace(/[şţŞŢ]/g, (c) => CEDILLA_TO_COMMA[c]),
  fold: (s) => s.replaceAll("ş", "ș").replaceAll("ţ", "ț"),
  foldLoose: (s) => s.replace(/[ăâ]/g, "a").replaceAll("î", "i").replaceAll("ș", "s").replaceAll("ț", "t"),
  inScript: (s) => /^[a-zăâîșțA-ZĂÂÎȘȚ -]+$/u.test(s.normalize("NFC")),
  hasOwnLetters: (text) => /[ăâîșțşţĂÂÎȘȚ]/.test(text),

  letters: ["ă", "â", "î", "ș", "ț"],
  particles: {
    answer: ["un", "o", "niște", "nişte", "niste", "a", "să", "sa"],
    articles: ["un", "o", "niște", "nişte", "niste"],
    forms: ["un", "o", "niște", "a", "să"],
  },
};
