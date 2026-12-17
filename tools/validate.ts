// Checks a vocabulary file: schema, ids, example structure and the language-specific spelling rules.
// Errors make the command fail; warnings are things a human should look at.
//
// Usage: npm run validate -- [ru|ro ...] [--file=path/to/words.json] [--verbose]

import fs from "node:fs";
import path from "node:path";
import { COURSES } from "../content/courses.ts";
import { LEVELS, type WordsFile } from "../content/schema.ts";
import { checkEntries, printIssues } from "./core/check.ts";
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
  const targets = COURSES[course].levelTargets;
  console.log(`\n${COURSES[course].name} (${path.relative(process.cwd(), file)}): ${data.entries.length} entries`);
  console.log(`  levels: ${LEVELS.map((l) => `${l} ${perLevel[l]}/${targets[l]}`).join(", ")}`);
  console.log(`  ${errors.length} errors, ${warnings.length} warnings`);
  printIssues(errors, warnings, verbose);
  if (errors.length) failed = true;
}
process.exit(failed ? 1 : 0);
