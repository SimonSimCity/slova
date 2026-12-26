<img src="assets/icon.svg" width="64" height="64" alt="">

# Learn Russian, Romanian & Turkish

A vocabulary trainer in the style of Nordlys: one app, three courses (Russian, Romanian and Turkish, the last still being written), all taught in English, levels A1 to B1, 2,500 words per course. A course appears in the app once all its content exists.

This repo holds the **app** ("Slova & Cuvinte", an installable web app that works offline) and the **content pipeline** behind it: word cards, grammar lessons, reading texts and mock tests.

## The app

```
npm run dev       # builds the content bundles (npm run app:data) and starts the app on http://localhost:5173
npm run build     # production build in dist/: a static site, any host works
npm run preview   # serves dist/ on the local network
```

Every push to `main` builds the app and deploys it to GitHub Pages ([.github/workflows/pages.yml](.github/workflows/pages.yml)): https://simonsimcity.github.io/slova/. An open app checks for a new version at start and every hour and shows "New version · Reload"; progress is untouched by updates (it is stored per card id, so editing a card keeps it).

React, Vite and vite-plugin-pwa; the code is in [app/src](app/src). Everything runs in the browser: the course content is loaded from `data/<course>.json` (made from `content/courses/` by [tools/build-app-data.ts](tools/build-app-data.ts)) and cached for offline use, and progress is stored on the device in IndexedDB. There is no account and no server (only the optional tutor signs in to OpenRouter); *Settings → Data* exports and imports a backup file (merge or replace), which is also the way to move progress to another device.

- **Today / Learn:** the day's reviews and new words (default 10 new per day per course, from the current level first), streak, daily goal, word of the day, progress per level. "Keep going" adds 5 more new words.
- **Study:** scheduling with FSRS ([ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs), target retention 90 %). A new word is introduced with its card, then quizzed. The quiz type follows how well the word is known: multiple choice and listening while it is new; flashcards both ways, fill the gap and typing as it settles; typing and word forms once it is mastered. Typed answers ignore stress marks; a missing Romanian article or diacritic, ё written as е, or a one-letter typo count as right with a note; a wrong Romanian article gets its own message. The checker suggests a rating, you choose (keys 1-4, Enter, Space). Words you keep forgetting (4 lapses) can be practised apart without changing their schedule.
- **Words:** search over all forms and translations, filters by status, level, part of speech and topic; the card with its inflection table, notes and examples.
- **Grammar:** the lessons, and practice from their exercises plus form drills filled from the word cards' inflection tables; 80 % passes.
- **Read:** the texts sentence by sentence, read aloud (a second voice for the other speaker in dialogues, slow mode), translation per sentence or for all; tap a word for its glossary entry or word card; a quiz (70 % counts as understood).
- **Tests:** the mock test per level, any combination of sections, scored at the end with an answer review; writing and speaking are self-assessed against the model answer and checklist.
- **Statistics, settings:** heatmap, words by status, accuracy, the reviews due in the next 14 days; daily limits, quiz types, flashcard direction, natural voices, device voice and speed, light/dark theme, on-screen Cyrillic keyboard.

**Tutor:** *Learn → Tutor* is a role-play with a language model through [OpenRouter](https://openrouter.ai) ([app/src/lib/tutor.ts](app/src/lib/tutor.ts) is the connection, [app/src/lib/roleplay.ts](app/src/lib/roleplay.ts) the scenes). Each scene has a fixed cast with name and gender; a reply with an unknown speaker or, in Russian, grammar of the other gender is asked for again. Corrections stand under the learner's message and in the summary. Everyone signs in with their own free account (OAuth with PKCE, no server); the key stays on the device and is left out of backups and of the link that shares the setup. The free models are often busy, so the app retries for up to a minute.

Speech has two engines:
- **Natural voices** (Settings → Speech, about 63 MB per voice, downloaded once): [Piper](https://github.com/rhasspy/piper) voices running on the device in WebAssembly (ONNX Runtime). The audio plays as media, so it follows the media volume and the iPhone's silent switch does not mute it. Russian uses Irina and Ruslan: a sentence whose grammar shows the speaker (*я была́* / *я был*, *я ра́да* / *я рад*) gets the matching voice, dialogue speakers keep one voice each (from their lines, else their name), everything else alternates. Romanian has Mihai, Turkish a choice of three male voices. The models are stored in the browser's private file storage, the runtime files in the service worker's cache, so they work offline. The app makes the next study card's clip ahead of time.
- **The device's voices** (Web Speech API) until a natural voice is downloaded. If a phone has no voice for the language, install one: iOS *Settings → Accessibility → Spoken Content → Voices*, Android *Settings → Text-to-speech*. On an iPhone they are quiet and silent mode mutes them; the app says so the first time they speak.

The phonemizer that runs in the browser ignores stress marks, so Russian course text gets its phonemes ahead of time from the newer espeak-ng in the `piper-tts` Python package, which follows them (*за́мок* / *замо́к*): `tools/phonemes.py` writes `content/courses/ru/phonemes.json` (every Russian string with a stress mark the app can say). Run it again after changing Russian content (`npm run app:data` first, then `python tools/phonemes.py ru` in a venv with `piper-tts`); text without phonemes is read by the browser's phonemizer.

"Can't listen now" pauses listening tasks for 30 minutes. The font is Noto Sans (bundled), because system fonts misplace the Russian stress marks.

## How the content is made

Facts come from open data; Claude only writes what needs judgement.

| From open data (no AI) | Written by Claude (subagents) |
|---|---|
| Word list: subtitle frequency (OpenSubtitles), lemmatized with Wiktionary's form tables | Whether a lemma belongs in the course (drops noise such as homographs, names, archaic words) |
| Inflection tables, Russian stress, IPA: English Wiktionary | Translations, explanation, typical mix-ups, memory aids, pronunciation hint |
| Example sentences with human English translations: Tatoeba | Choice of three examples (A1, A2, B1), own sentences where Tatoeba has none; level and topic tags |

```
npm run fetch:sources     # ~2 GB: frequency lists, Wiktionary extracts (kaikki.org), Tatoeba sentences
npm run build:lexicon     # ~30 s per language → content/build/<course>/lexicon.json (3,200 ranked drafts) and dict.tsv
/vocab-session            # in Claude Code: one session of subagent jobs (see below)
npm run validate          # checks content/courses/<course>/words.json
```

`build:lexicon` covers, for the top 2,500 lemmas: Russian 96% inflection tables, 100% IPA, 99% with 3+ Tatoeba sentences; Romanian 94% tables, 61% IPA, 79% with 3+ Tatoeba sentences; Turkish 94% tables, 77% IPA, 97% with 3+ Tatoeba sentences. Where data is missing the worker fills it in and the checker requires it.

## Sessions

In a Claude Code session in this repo, run the project skill `/vocab-session`. It merges what the last session finished, prepares the next jobs (default 256 lemmas per language), starts one subagent per bundle of four jobs, merges and validates the results and spot-checks them. About ten sessions cover both courses; an interrupted session is picked up by the next one.

The building blocks:

```
npm run jobs -- progress                               # how far each course is
npm run jobs -- session [--words=256] [--per-agent=4]  # prepare the next session, print one brief per subagent
npm run jobs -- check jobs/ru/ru-words-0004.json       # the worker runs this on its own result until it passes
npm run jobs -- ingest                                 # merge passing results, move jobs to jobs/<course>/done/
npm run jobs -- prepare ru --count=64                  # prepare jobs without a session
```

A job file holds the drafts and the task; instructions and answer schema are shared per course (`jobs/<course>/words.instructions.md`, `.schema.json`). Workers follow [tools/WORKER.md](tools/WORKER.md).

## Core words and curation

Subtitles over-represent film vocabulary (crime, military, fantasy, slang) and under-count everyday words: months, colours, food, shops. `content/courses/<course>/core.txt` lists the everyday words from the official level descriptions (Romanian: the lexical inventories of *Descrierea minimală a limbii române*, UBB Cluj 2016; Turkish: there is no official word list per level, so A1 and A2 come from the expert-levelled target word lists of Ünal 2019, an MA thesis at Marmara University, and B1 from frequency alone; Russian: the TRKI elementary/basic topics, checked against the TRKI-2 lexical minimum, Zlatoust 2014). `build:lexicon` keeps them whatever their frequency, and `npm run jobs -- session --core` prepares jobs for the ones without a card. For each core word added, curation retires a weaker card (recorded in `dropped` with the reason) and rebalances the levels to 520 / 980 / 1,000. Writing the reading texts and tests showed more gaps (numbers 11-90, Russian ordinals, Romanian *nimic* and *român*, feminine job nouns, everyday words such as *да́ча*, *экску́рсия*, *anotimp*, *librărie*): they were added to `core.txt` in a second pass, everyday words the A1 texts needed (*библиоте́ка*, *остано́вка*, *muzeu*, *stație*) moved up to A1, and rare B1 words that no lesson, text or test uses were retired. Romanian ordinals (*al doilea*, *a treia*) count as forms of the numbers. Turkish followed the same path: after the frequency sessions the 304 thesis core words without a card were written, and a curation pass retired 311 cards (crime, film, military and fantasy words, archaic or formal words, near-duplicates such as *şahit* next to *tanık*) and set the levels, keeping numbers, months, days, colours and family words at A1. Wiktionary files many Turkish adjectives and adverbs as nouns; workers correct the part of speech (`correctPos`), and the card keeps the forms Wiktionary gives under the old one.

## Grammar lessons

`content/courses/<course>/grammar-syllabus.json` lists the lessons per level with the points each covers, taken from the official level descriptions: for Romanian the grammar inventories (*Clase gramaticale*) of the *Descrierea minimală* (33 lessons), for Turkish the grammar list per level of *Türkçenin Yabancı Dil Olarak Öğretimi Programı* (Türkiye Maarif Vakfı with MEB, 2020; 35 lessons), for Russian the grammar of the TRKI standards for the elementary, basic and first levels (36 lessons; the standard texts were not reachable for download, so the points follow their published contents).

A lesson (`content/courses/<course>/grammar.json`, format in [content/schema.ts](content/schema.ts)) has 3-6 sections (explanation, table, examples), a summary, 10-12 exercises (fill the gap, multiple choice) and up to three form drills. Drills hold no words: the app fills them from the inflection tables of the word cards at or below the lesson's level, so practice comes from Wiktionary data.

In Claude Code, run `/grammar-session`; the building blocks:

```
npm run jobs -- session --grammar [--lessons=8] [--per-agent=2] [--only=ru:g:prepositional]
npm run jobs -- sentences ru '\bв \w+е\b' --level=A1   # Tatoeba sentences for a pattern, easiest vocabulary first
npm run jobs -- word ru книга                            # a word card's level and inflection table
```

`build:lexicon` also writes `content/build/<course>/sentences.tsv` (every Tatoeba sentence with an English translation) and `lemmas.tsv` (which lemmas a written form belongs to), so the search can rank sentences by the vocabulary they need. The checker applies the word-card rules to every target-language word in a lesson (stress and spelling against Wiktionary, Tatoeba sentences copied exactly) and checks the structure, that each exercise has one gap and a valid answer, that a one-word answer is a form of its hint, that drills match at least 15 word cards, and which words are above the lesson's level.

## Reading texts and tests

`content/courses/<course>/reading-plan.json` lists 30 reading texts per course, 10 per level: dialogues, stories, messages, emails, notices and short articles on the everyday situations of the official level descriptions (TRKI topics; the communication domains of the *Descrierea minimală*; the themes of the Maarif programme), each with the grammar lessons it practises. There is no open source of graded texts for these languages, so subagents write them, with a sentence-by-sentence English translation, a glossary and 3-5 comprehension questions (`texts.json`). The checker requires every word above the text's level or outside the course to be glossed and keeps the glossary short, so a text is readable with the cards learned so far; when a text is merged, each written form is linked to the word cards it can belong to, so the app can open the card on a tap.

`tests.json` holds one mock test per level, built like the official exams (TRKI subtests; the skills of the Romanian certificates; MEB's Türkçe Dil Yeterlikleri Sınavı, which grades A1 to B1): 20 vocabulary and grammar items linked to the lesson they test, 5 short reading texts, 10 listening items (read aloud by the app's text-to-speech) and writing and speaking tasks with a model answer and a checklist for self-assessment.

In Claude Code, run `/reading-session`; the building blocks:

```
npm run jobs -- session --texts [--count=10] [--per-agent=3] [--only=ru:t:a1-meeting]
npm run jobs -- session --tests [--per-agent=2] [--only=ru:test:a1:listening]
npm run jobs -- vocab ru A1 'Я рабо́таю в бухгалте́рии.'   # words above a level or not in the course
```

## What the checker verifies

- The answer matches the schema and covers exactly the requested lemmas, in order.
- Tatoeba examples are copied exactly (only stress marks and diacritics may change); three examples, A1, A2, B1, each containing the headword (warning).
- **Russian:** every multi-syllable word in the examples has a stress mark, and the stress matches one Wiktionary gives for that word form; no Latin look-alike letters.
- **Romanian:** no cedilla ş/ţ; î/â placement; words Wiktionary does not know (typos, missing diacritics) are reported as warnings.
- **Turkish:** verb tables must match the regular forms (built by rule in [content/languages/tr-morph.ts](content/languages/tr-morph.ts): vowel harmony, softening, ye/de); a word no table lists is accepted if taking off suffixes that follow vowel harmony (case, possessive, copula, -ki, -mA …) leads to a known word (evdeyim → evde, kitaplarımızdan → kitap), so harmony mistakes (evlar) still show up.
- No target-language letters in English fields; no example sentence used twice in a course.

## Files

- [content/schema.ts](content/schema.ts): the data format (Zod), shared by pipeline, checker and, later, the app.
- [content/courses.ts](content/courses.ts): data sources and the rules given to the workers.
- [content/languages/](content/languages/): one module per target language: course settings, its rules for the workers and its text rules (lower case, letters a lookup folds, script), shared by pipeline and app. [tools/languages/](tools/languages/) and [app/src/lib/lang/](app/src/lib/lang/) hold the language's parts for the pipeline (Wiktionary tables, spelling and stress checks) and for the app (card display, forms tables, form quizzes).
- `content/courses/<course>/words.json`: the course vocabulary, plus the lemmas that were reviewed and dropped.
- `content/courses/<course>/grammar-syllabus.json` and `grammar.json`: the grammar syllabus and the written lessons.
- `content/courses/<course>/reading-plan.json`, `texts.json` and `tests.json`: the reading plan, the reading texts and the mock tests.
- [tools/](tools/): the pipeline. `content/sources/`, `content/build/` and `jobs/` are generated and not in git.
- [app/](app/): the app; [vite.config.ts](vite.config.ts) builds it, `app/public/data/` and `dist/` are generated.

## Sources and licences

- Word frequency: [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords), OpenSubtitles 2018 (CC BY-SA 4.0)
- Inflection, stress, IPA, senses: English Wiktionary via [kaikki.org](https://kaikki.org) / wiktextract (CC BY-SA 4.0)
- Example sentences marked `tatoeba:<id>`: [Tatoeba](https://tatoeba.org) (CC BY 2.0 FR)
- App: React, Dexie, ts-fsrs (MIT); Noto Sans (SIL Open Font License)

For personal use.

## Next steps

1. Russian locative forms in -у́ (*в лесу́*) and participles on the cards, so drills and the vocabulary check can cover them.
