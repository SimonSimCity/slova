// Turkish: standard Turkish of Turkey, spelling of the Turkish Language Association (TDK).

import type { Language } from "./types.ts";

export const tr: Language = {
  id: "tr",
  name: "Turkish",
  native: "Türkçe",
  ttsLang: "tr-TR",
  levelTargets: { A1: 520, A2: 980, B1: 1000 },
  frequencyUrl: "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/tr/tr_50k.txt",
  wiktionaryUrl: "https://kaikki.org/dictionary/Turkish/kaikki.org-dictionary-Turkish.jsonl",
  tatoeba: "tur",
  styleGuide: `Target language: Turkish (standard Turkish of Turkey, TDK spelling).

Spelling:
- Always use the Turkish letters ç ğ ı ö ş ü and the dotted capital İ: the capital of i is İ (İstanbul, İyi), the capital of ı is I (Işık). Never write ASCII substitutes.
- A circumflex only where the TDK dictionary writes it (hâlâ "still", kâr "profit", dükkân, rüzgâr).
- Suffixes on proper names follow an apostrophe: İstanbul'da, Ayşe'nin, Türkiye'ye.
- Written separately: the question particle mı/mi/mu/mü with its endings (Geliyor musun?), de/da "also, too", ki "that", ile when it means "and/with" as a word.
- Many Tatoeba sentences lack the Turkish letters: you may fix the spelling of a Tatoeba sentence (letters and apostrophes only); the checker accepts that. If it needs more changes, write your own sentence instead.

Pronunciation "simple": English-friendly respelling with the stressed syllable in capitals, as Wiktionary's IPA marks it: "merhaba" → "MER-ha-ba", "teşekkürler" → "teh-shek-kewr-LER", "çocuk" → "cho-JOOK", "ağaç" → "aa-ACH". Write c as "j", ç as "ch", ş as "sh", ı as "uh", ö as "ur" (as in British "fur", lips rounded), ü as "ew" (as in "few", lips rounded); ğ lengthens the vowel before it ("dağ" → "daa") and is never pronounced as g. Most words stress the last syllable; place names (ANkara, İSTANbul), many adverbs (ŞIMdi) and words before an unstressed suffix (gelMEdi) do not.

Explanations: point out the vowel harmony of the word's suffixes where it surprises (saat → saatler, saati: a loanword that takes front vowels), a stem that changes before a vowel (kitap → kitabı, ağız → ağzı), the aorist of verbs (gelir, alır but yapar: one-syllable verbs are irregular), the case a verb takes (bir şeye bakmak "to look at", bir şeyden korkmak "to be afraid of"), and word order (verb last). Learners are English speakers who know no Turkic language; loanwords from French, Arabic or Persian make good memory aids.

"government" (verbs only): the case of the object, with the suffix and the case name: "-i (accusative)", "-e (dative)", "-de (locative)", "-den (ablative)", "ile (with)"; null if the verb takes no object.

Part of speech: Wiktionary files many Turkish adjectives, adverbs and interjections as nouns (eski, açık, geri, merhaba). When a word is mainly used as something else, set "correctPos" (eski: adj, geri: adv, merhaba: interj); its table then goes away (adjectives and adverbs have none). Keep one card per word: when the corrected part of speech already has a card in the course, drop this lemma instead.

If the task says a lemma has no inflection table, write "forms" yourself: nouns "tr-noun" (singular and plural: nom, acc (definite accusative), dat, loc, abl, gen; possessive: one thing possessed, sg1 kitabım … pl3 kitapları; plural or possessive null where they do not exist); verbs "tr-verb" (present continuous, past and future for all persons, aorist 3rd person singular positive and negative, negative present and past 3rd person singular, imperative singular and plural). Adjectives and other words have no table ("none").`,
  official: {
    coreLists: "Turkish learner vocabulary (Marmara University A1-A2 lists, Maarif programme)",
    syllabus: "Türkçenin Yabancı Dil Olarak Öğretimi Programı (Türkiye Maarif Vakfı and MEB, 2020)",
    testModel: "Skills tested by MEB's Türkçe Dil Yeterlikleri Sınavı (TDYS, bands A1-B1): reading, listening, writing and speaking, plus a vocabulary and grammar part.",
    exams: "TDYS",
  },
  stress: false,
  ownScript: false,

  lower: (s) => s.toLocaleLowerCase("tr"),
  spelling: (s) => s,
  // Subtitles and many Tatoeba sentences drop the circumflex (hala for hâlâ).
  fold: (s) => s.replaceAll("â", "a").replaceAll("î", "i").replaceAll("û", "u"),
  foldLoose: (s) => s.replaceAll("ç", "c").replaceAll("ğ", "g").replaceAll("ı", "i").replaceAll("ö", "o").replaceAll("ş", "s").replaceAll("ü", "u"),
  inScript: (s) => /^[a-zçğıöşüâîûA-ZÇĞİÖŞÜÂÎÛ -]+$/u.test(s.normalize("NFC")),
  hasOwnLetters: (text) => /[çğıöşüİÇĞÖŞÜ]/.test(text),

  letters: ["ç", "ğ", "ı", "ö", "ş", "ü"],
};
