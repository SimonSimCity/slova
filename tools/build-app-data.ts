// Copies the course content the app needs into app/public/data/<course>/ (served and cached offline by the app).
// Usage: npm run app:data

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COURSE_IDS, TAGS, type GrammarFile, type TestsFile, type TextsFile, type WordsFile } from "../content/schema.ts";
import { SOURCES } from "../content/courses.ts";
import { LANGUAGES } from "../content/languages/index.ts";

const root = join(import.meta.dirname, "..");
const read = <T>(course: string, file: string): T => JSON.parse(readFileSync(join(root, "content/courses", course, file), "utf8"));

const index: Record<string, unknown> = {};
for (const course of COURSE_IDS) {
  // A course appears in the app once all its content exists (a new language is built up over several sessions).
  const missing = ["words.json", "grammar.json", "texts.json", "tests.json"].filter((f) => !existsSync(join(root, "content/courses", course, f)));
  if (missing.length) {
    console.log(`${course}: not in the app yet (missing ${missing.join(", ")})`);
    continue;
  }
  const words = read<WordsFile>(course, "words.json");
  const grammar = read<GrammarFile>(course, "grammar.json");
  const texts = read<TextsFile>(course, "texts.json");
  const tests = read<TestsFile>(course, "tests.json");
  const bundle = {
    course,
    name: LANGUAGES[course].name,
    ttsLang: LANGUAGES[course].ttsLang,
    sources: SOURCES,
    tags: TAGS,
    words: words.entries,
    lessons: [...grammar.lessons].sort((a, b) => a.order - b.order),
    texts: [...texts.texts].sort((a, b) => a.order - b.order),
    tests: tests.tests,
  };
  const json = JSON.stringify(bundle);
  const version = createHash("sha1").update(json).digest("hex").slice(0, 10);
  const dir = join(root, "app/public/data");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${course}.json`), json);
  // Pronunciations with the course's stress for the natural voices (tools/phonemes.py), loaded when they speak.
  const phonemes = join(root, "content/courses", course, "phonemes.json");
  if (existsSync(phonemes)) writeFileSync(join(dir, `${course}-phonemes.json`), JSON.stringify(JSON.parse(readFileSync(phonemes, "utf8"))));
  index[course] = { version, words: bundle.words.length, lessons: bundle.lessons.length, texts: bundle.texts.length, tests: bundle.tests.length };
  console.log(`${course}: ${bundle.words.length} words, ${bundle.lessons.length} lessons, ${bundle.texts.length} texts, ${bundle.tests.length} tests, ${(json.length / 1e6).toFixed(1)} MB (${version})`);
}
writeFileSync(join(root, "app/public/data/index.json"), JSON.stringify(index, null, 2));
