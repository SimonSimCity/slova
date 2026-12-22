---
name: grammar-session
description: Run the next session of grammar lesson writing for the Russian/Romanian courses in this repo - prepare lesson jobs from the syllabus, run one subagent per bundle, merge, validate and review. Use when asked to write or continue grammar lessons.
---

# Grammar session

The syllabus (`content/courses/<course>/grammar-syllabus.json`) comes from the official level descriptions. Subagents write one lesson per job: explanation, tables, examples (Tatoeba where possible), exercises and form drills. Lessons go to `content/courses/<course>/grammar.json`.

0. If `content/build/<course>/sentences.tsv` is missing, run `npm run build:lexicon` (and `npm run fetch:sources` first if `content/sources/` is empty).
1. Run `npm run -s jobs -- progress`, then `npm run -s jobs -- session --grammar` (options: `--lessons=8` per course, `--per-agent=2`, `--only=ru:g:…,ro:g:…`). If it prints "Nothing to do", report the progress and stop.
2. Start one `general-purpose` subagent per printed brief, all in a single message, passing the brief verbatim. Wait for all of them.
3. Run `npm run -s jobs -- ingest`, then `npm run -s validate`. Jobs that still fail stay in `jobs/<course>/` for the next session; mention them.
4. Review every new lesson yourself (print it with a short node script): forms and endings in tables, stress, whether the explanation is right and pitched at the level, exercises with exactly one correct answer, and grammar from later lessons. Fix mistakes in `grammar.json` (edit with the Edit tool, or load and save with `loadGrammar`/`saveGrammar`). Word card errors the workers report: fix them in `words.json` through `loadWords`/`saveWords`. Systematic problems go into `GRAMMAR_GUIDE` in `content/courses.ts`.
5. Report in a few lines: progress, what you fixed, what is still open. Do not commit.
