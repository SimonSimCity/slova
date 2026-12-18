// Per-course metadata, data sources and the language-specific rules handed to the workers.

import type { CourseId, Level } from "./schema.ts";

export type Course = {
  id: CourseId;
  /** Name of the target language as shown in the app. */
  name: string;
  /** BCP 47 tag for text-to-speech. */
  ttsLang: string;
  /** Target number of words per level (A1/A2/B1), modelled on Nordlys' 520/981/999 split. */
  levelTargets: Record<Level, number>;
  /** Frequency list from hermitdave/FrequencyWords (OpenSubtitles 2018, CC BY-SA 4.0). */
  frequencyUrl: string;
  /** English Wiktionary extract for the language (kaikki.org / wiktextract, CC BY-SA 4.0). */
  wiktionaryUrl: string;
  /** Tatoeba language code (ISO 639-3). */
  tatoeba: string;
  /** Rules specific to this language, appended to the shared worker instructions. */
  styleGuide: string;
};

const FREQ = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018";
const KAIKKI = "https://kaikki.org/dictionary";

export const SOURCES = [
  "Word frequency: hermitdave/FrequencyWords, OpenSubtitles 2018 (CC BY-SA 4.0)",
  "Inflection, stress, IPA, senses: English Wiktionary via kaikki.org/wiktextract (CC BY-SA 4.0)",
  "Example sentences marked tatoeba:<id>: Tatoeba, tatoeba.org (CC BY 2.0 FR)",
];

export const COURSES: Record<CourseId, Course> = {
  ru: {
    id: "ru",
    name: "Russian",
    ttsLang: "ru-RU",
    levelTargets: { A1: 520, A2: 980, B1: 1000 },
    frequencyUrl: `${FREQ}/ru/ru_50k.txt`,
    wiktionaryUrl: `${KAIKKI}/Russian/kaikki.org-dictionary-Russian.jsonl`,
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
  },
  ro: {
    id: "ro",
    name: "Romanian",
    ttsLang: "ro-RO",
    levelTargets: { A1: 520, A2: 980, B1: 1000 },
    frequencyUrl: `${FREQ}/ro/ro_50k.txt`,
    wiktionaryUrl: `${KAIKKI}/Romanian/kaikki.org-dictionary-Romanian.jsonl`,
    tatoeba: "ron",
    styleGuide: `Target language: Romanian (standard Romanian as used in Romania, current spelling norm of 1993).

Spelling:
- Always write ș and ț with comma below (U+0219, U+021B; capitals U+0218, U+021A). Never use the cedilla letters ş ţ Ş Ţ.
- Use â inside words and î at the start and end of words and at the start of compound parts ("înainte", "a coborî", "neînțeles", "România", "sunt" not "sînt").
- Always use the diacritics ă â î ș ț. Many Tatoeba sentences lack diacritics or use cedillas: you may fix the spelling of a Tatoeba sentence (diacritics only); the checker accepts that. If it needs more changes, write your own sentence instead.

Pronunciation "simple": English-friendly respelling with the stressed syllable in capitals: "carte" → "KAR-teh", "ce" → "cheh", "chiar" → "kyar", "ăsta" → "UH-sta", "mulțumesc" → "mool-tsoo-MESK". Write ă as "uh" and â/î as "ih" (a sound between "i" and "u", tongue pulled back) and say so in the explanation of words where it matters.

Explanations: point out gender (especially the neuter, which is masculine in the singular and feminine in the plural), the enclitic definite article, the verb group where it matters, and where Romanian resembles Latin, Italian, French or English (memory aids) or has false friends. Learners are English speakers who may know some French, Spanish or Italian.

If the task says a lemma has no inflection table, write "forms" yourself: nouns "ro-noun" (sgIndef with "un"/"o", the other forms enclitic: "omul", "oamenii", "omului", "oamenilor"; null for forms that do not exist, so plural-only nouns like ochelari have null singular forms; replace a given table that puts plural forms in the singular slots); verbs "ro-verb" (infinitive with "a", group I, I-ez, II, III, IV, IV-esc, IV-ăsc or irregular, present without pronouns, null for the persons of impersonal verbs like plouă, conjunctive3 with "să"); adjectives "ro-adj" (masculine/feminine singular and plural).`,
  },
};

export const SHARED_GUIDE = `You write entries for a vocabulary trainer for English-speaking adult learners, levels A1 to B1. Everything that explains (translations, explanation, confusions, mnemonic, pronunciation hints, English example translations) is in English. Write natural, correct English.

The word list comes from film-subtitle frequency, lemmatized automatically with Wiktionary, so it contains some noise. For each lemma you get its Wiktionary senses, its inflection table (already done, you do not write it) and candidate example sentences from Tatoeba with their English translations.

First decide whether the lemma belongs in the course:
- Answer {"keep": false, "reason": …} for: lemmatization errors (a rare homograph that only got its rank from a common word, e.g. a noun reading of a verb form), archaic or pre-reform spellings, names, abbreviations, foreign words, subtitle artefacts, vulgar or slur words, and words a learner up to B1 does not need. Mild colloquial words that are common in speech stay in.
- Keep the senses a learner needs; ignore rare Wiktionary senses.
- One card per word: Wiktionary often splits one word into several parts of speech (так adverb/particle/conjunction, când adverb/conjunction, hai/haide). Keep a second card only when its meaning is clearly different for a learner (да "yes" vs emphatic да); otherwise drop it with the reason "same word as <lemma> (<pos>)" and do not rely on it in the other card's explanation. The task says when a card for the same spelling already exists. Inflected forms used as words (ziua, noaptea, seara "in the evening") belong in the card of their base noun or adjective.
- Do not drop a word just because it does not fit the form schema: if a learner needs it (e.g. a grammatical marker), keep it, explain it, and say what you were unsure about in your final reply.

Every kept entry:
- "translations": 1-4 English equivalents, most common meaning first. Verbs as "to …", nouns without article.
- "explanation": 2-3 sentences. Say what the word means and how it is actually used, plus the one grammar point a learner at this level needs. No fluff, no "This word is very important".
- "confusions": only if there is a real, typical mix-up (similar word, false friend with English, near-synonym). Otherwise null. Most entries have null.
- "mnemonic": only if a genuinely good memory hook exists. Otherwise null. Most entries have null.
- "pronunciation": the "simple" hint (see the language rules). The IPA comes from Wiktionary; write "ipa" yourself only when the task says Wiktionary has none, otherwise null.
- "examples": exactly three, in this order: one A1, one A2, one B1. Each must contain the headword (in any inflected form) in the sense you explain.
  - Prefer the Tatoeba candidates: give "tatoeba" = its id and copy its text exactly (Russian: add stress marks; Romanian: you may fix diacritics). Improve the English translation if it is wrong or unnatural.
  - When no candidate fits a level, write your own sentence and set "tatoeba" to null.
  - A1: short, only very common words. A2: everyday situations. B1: may have a subordinate clause.
  - Sentences are about everyday adult life: work, family, shopping, travel, health, authorities, leisure. Avoid crime, violence and film drama.
- "level": the CEFR level at which a learner should know this word. You are given a suggested level from corpus frequency; keep it unless the word is clearly more basic (weekday names, "bread") or clearly more advanced than the suggestion.
- "tags": 1-3 topic ids from the allowed list.
- "forms": null, unless the task says the lemma has no inflection table and it is a noun, verb or adjective. Exception: if the given table clearly belongs to a homograph with another meaning (Romanian bar "unit of pressure", plural bari, while you teach bar "pub", plural baruri), write the full correct table in "forms" and name it in your final reply. Do not rewrite a table only because a rarer variant is listed.

Accuracy matters more than anything else.`;
