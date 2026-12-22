---
name: reading-session
description: Run the next session of reading texts or mock tests for the Russian/Romanian courses in this repo - prepare jobs from the reading plan or the test sections, run one subagent per bundle, merge, validate and review. Use when asked to write or continue reading texts or tests.
---

# Reading texts and tests session

Reading texts follow `content/courses/<course>/reading-plan.json` (10 per level, topics from the official level descriptions) and go to `texts.json`. Mock tests (one per level, four sections: grammar, reading, listening, production) go to `tests.json`. Write the texts first: the test tasks tell writers which situations the texts already cover.

0. If `content/build/<course>/lemmas.tsv` is missing, run `npm run build:lexicon` (and `npm run fetch:sources` first if `content/sources/` is empty).
1. Run `npm run -s jobs -- progress`, then `npm run -s jobs -- session --texts` (options: `--count=10` per course, `--per-agent=3`, `--only=ru:t:…,ro:t:…`) or, once the texts are done, `session --tests` (`--count=12`, `--per-agent=2`, `--only=ru:test:a1:listening,…`). If it prints "Nothing to do", report the progress and stop.
2. Start one `general-purpose` subagent per printed brief, all in a single message, passing the brief verbatim. Wait for all of them.
3. Run `npm run -s jobs -- ingest`, then `npm run -s validate`. Jobs that still fail stay in `jobs/<course>/` for the next session; mention them.
4. Review every new text and test section yourself (print it with a short node script): forms, endings and stress; whether the language is natural and at the level; whether each question has exactly one right answer according to the text; translations; grammar above the level. Fix mistakes in `texts.json` / `tests.json` (Edit tool, or `loadTexts`/`saveTexts`, `loadTests`/`saveTests`; after changing a text's sentences, recompute its `links` with `buildLinks`). Word card errors the workers report: fix them in `words.json` through `loadWords`/`saveWords`. Systematic problems go into `READING_GUIDE` or `TESTS_GUIDE` in `content/courses.ts`.
5. Report in a few lines: progress, what you fixed, what is still open. Do not commit.
