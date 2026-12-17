---
name: vocab-session
description: Run the next session of the Russian/Romanian vocabulary generation for this repo - prepare job files, run one subagent per bundle, merge, validate and spot-check. Use when asked to run or continue a vocabulary session.
---

# Vocabulary session

One session advances both courses by the next batch of lemmas (default 256 per language, 4 subagents per language, 64 lemmas each). Forms, stress, IPA and example candidates come from Wiktionary and Tatoeba; the subagents write the English explanations, choose examples, set level and tags, or drop lemmas that do not belong. Sessions resume by themselves; just run the next one.

0. If `content/build/ru/lexicon.json` or `content/build/ro/lexicon.json` is missing, run `npm run fetch:sources` (about 2 GB, once) and `npm run build:lexicon` first.
1. Run `npm run -s jobs -- progress`, then `npm run -s jobs -- session` (options: `--words=256`, `--per-agent=4`). It merges anything an earlier session finished, prepares the new jobs and prints one brief per subagent. If it prints "Nothing to do", report the progress and stop.
2. Start one `general-purpose` subagent per printed brief, all in a single message, passing the brief verbatim. Wait for all of them.
3. Run `npm run -s jobs -- ingest`, then `npm run -s validate`.
   - Errors: fix the entry in `content/courses/<course>/words.json` with the Edit tool.
   - Warnings about an example "also used in": two subagents wrote the same sentence; rewrite one of the two (keep the headword, level and English translation in step).
   - Jobs that still fail stay in `jobs/<course>/`; the next session hands them to a new subagent. Mention them in the report. If one fails because of the data (a wrong draft), fix the cause in `tools/build-lexicon.ts` or `tools/core/wiktionary.ts`.
4. Spot-check per course: three new entries with the most grammar, the dropped lemmas, and anything the subagents said they were unsure about. Check that explanations are correct, examples natural and at the right level, and drops justified. If a mistake is systematic, add a rule to `content/courses.ts` so later sessions avoid it.
5. Report in a few lines: `npm run -s jobs -- progress`, what you fixed, what is still open. Do not commit.
