<img src="assets/icon.svg" width="64" height="64" alt="">

# Learn Russian & Romanian

A vocabulary trainer in the style of Nordlys: one app, two courses (Russian and Romanian), both taught in English, levels A1 to B1, 2,500 words per course.

This repo currently holds the **content pipeline**. The app comes next.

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

`build:lexicon` covers, for the top 2,500 lemmas: Russian 96% inflection tables, 100% IPA, 99% with 3+ Tatoeba sentences; Romanian 94% tables, 61% IPA, 79% with 3+ Tatoeba sentences. Where data is missing the worker fills it in and the checker requires it.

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

## What the checker verifies

- The answer matches the schema and covers exactly the requested lemmas, in order.
- Tatoeba examples are copied exactly (only stress marks and diacritics may change); three examples, A1, A2, B1, each containing the headword (warning).
- **Russian:** every multi-syllable word in the examples has a stress mark, and the stress matches one Wiktionary gives for that word form; no Latin look-alike letters.
- **Romanian:** no cedilla ş/ţ; î/â placement; words Wiktionary does not know (typos, missing diacritics) are reported as warnings.
- No target-language letters in English fields; no example sentence used twice in a course.

## Files

- [content/schema.ts](content/schema.ts): the data format (Zod), shared by pipeline, checker and, later, the app.
- [content/courses.ts](content/courses.ts): per-course settings, data sources and the rules given to the workers.
- `content/courses/<course>/words.json`: the course vocabulary, plus the lemmas that were reviewed and dropped.
- [tools/](tools/): the pipeline. `content/sources/`, `content/build/` and `jobs/` are generated and not in git.

## Sources and licences

- Word frequency: [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords), OpenSubtitles 2018 (CC BY-SA 4.0)
- Inflection, stress, IPA, senses: English Wiktionary via [kaikki.org](https://kaikki.org) / wiktextract (CC BY-SA 4.0)
- Example sentences marked `tatoeba:<id>`: [Tatoeba](https://tatoeba.org) (CC BY 2.0 FR)

For personal use.

## Next steps

1. Run the sessions (`/vocab-session`) until both courses have 2,500 words.
2. Curate: subtitles over-represent drama vocabulary and miss everyday words (months, food, authorities). Compare with official level lists (Russian: TRKI lexical minimum; Romanian: Descrierea minimală) and add what is missing.
3. Grammar lessons, reading texts and tests, then the app.
