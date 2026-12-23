// Checks a vocabulary file (schema, ids, example structure, language-specific spelling rules), the grammar lessons,
// the reading texts and the mock tests.
// Errors make the command fail; warnings are things a human should look at.
//
// Usage: npm run validate -- [ru|ro ...] [--file=path/to/words.json] [--verbose]

import fs from "node:fs";
import path from "node:path";
import { LANGUAGES } from "../content/languages/index.ts";
import { LEVELS, type WordsFile } from "../content/schema.ts";
import { checkEntries, printIssues } from "./core/check.ts";
import { checkLesson, loadGrammar, loadSyllabus } from "./core/grammar.ts";
import { checkTest, loadTests, pendingSections } from "./core/exam.ts";
import { checkText, loadPlan, loadTexts } from "./core/reading.ts";
import { courseDir, coursesFromArgs, parseArgs, readJson } from "./lib.ts";

const { flags, rest } = parseArgs();
const verbose = flags.verbose === "true";

let failed = false;
for (const course of coursesFromArgs(rest)) {
  const file = flags.file ?? path.join(courseDir(course), "words.json");
  if (!fs.existsSync(file)) {
    console.log(`${course}: ${file} not found, skipped`);
    continue;
  }
  const data = readJson<WordsFile>(file);
  if (data.course !== course) throw new Error(`${file} is for course "${data.course}", not "${course}"`);

  const { errors, warnings, perLevel } = checkEntries(course, data.entries);
  const targets = LANGUAGES[course].levelTargets;
  console.log(`\n${LANGUAGES[course].name} (${path.relative(process.cwd(), file)}): ${data.entries.length} entries`);
  console.log(`  levels: ${LEVELS.map((l) => `${l} ${perLevel[l]}/${targets[l]}`).join(", ")}`);
  console.log(`  ${errors.length} errors, ${warnings.length} warnings`);
  printIssues(errors, warnings, verbose);
  if (errors.length) failed = true;

  if (flags.file) continue;
  const grammar = loadGrammar(course);
  const syllabus = loadSyllabus(course).lessons;
  const issues = grammar.lessons.map((l) => checkLesson(course, l, grammar.lessons));
  const gErrors = issues.flatMap((i) => i.errors);
  const gWarnings = issues.flatMap((i) => i.warnings);
  const unknown = grammar.lessons.filter((l) => !syllabus.some((s) => s.id === l.id));
  for (const l of unknown) gErrors.push({ id: l.id, msg: "lesson is not in grammar-syllabus.json" });
  for (const l of grammar.lessons) {
    const order = syllabus.findIndex((s) => s.id === l.id) + 1;
    if (order && l.order !== order) gErrors.push({ id: l.id, msg: `order ${l.order}, but the syllabus has it at ${order} (re-save with saveGrammar)` });
  }
  console.log(`  grammar: ${grammar.lessons.length}/${syllabus.length} lessons, ${gErrors.length} errors, ${gWarnings.length} warnings`);
  printIssues(gErrors, gWarnings, verbose);
  if (gErrors.length) failed = true;

  const texts = loadTexts(course).texts;
  const plan = loadPlan(course).texts;
  const tIssues = texts.map((t) => checkText(course, t));
  const tErrors = tIssues.flatMap((i) => i.errors);
  for (const t of texts) if (!plan.some((p) => p.id === t.id)) tErrors.push({ id: t.id, msg: "text is not in reading-plan.json" });
  console.log(`  texts: ${texts.length}/${plan.length}, ${tErrors.length} errors, ${tIssues.flatMap((i) => i.warnings).length} warnings`);
  printIssues(tErrors, tIssues.flatMap((i) => i.warnings), verbose);
  if (tErrors.length) failed = true;

  const tests = loadTests(course).tests;
  const xIssues = tests.map((t) => checkTest(course, t));
  const xErrors = xIssues.flatMap((i) => i.errors);
  console.log(`  tests: ${12 - pendingSections(course).length}/12 sections, ${xErrors.length} errors, ${xIssues.flatMap((i) => i.warnings).length} warnings`);
  printIssues(xErrors, xIssues.flatMap((i) => i.warnings), verbose);
  if (xErrors.length) failed = true;
}
process.exit(failed ? 1 : 0);
