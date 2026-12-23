// Job files: the AI part of the pipeline, done by any Claude worker (for example Claude Code subagents).
// The lexicon drafts (npm run build:lexicon) already hold forms, stress, IPA and example candidates;
// a worker writes the English explanations, picks examples, sets level and tags, or drops the lemma.
//
//   npm run jobs -- session [--words=256] [--per-job=16] [--per-agent=4]  # next session: prepares jobs, prints one brief per subagent
//   npm run jobs -- session --core                                        # jobs for the core words of content/courses/<course>/core.txt
//   npm run jobs -- session --grammar [--lessons=8] [--only=id,…] [--per-agent=2]  # grammar lessons from content/courses/<course>/grammar-syllabus.json
//   npm run jobs -- session --texts [--count=10] [--per-agent=3]          # reading texts from content/courses/<course>/reading-plan.json
//   npm run jobs -- session --tests [--per-agent=2]                       # mock tests, one job per section and level
//   npm run jobs -- vocab ru A1 'текст'                                   # words of a text above a level or not in the course
//   npm run jobs -- sentences ru 'в \S+е\b' [--level=A1] [--limit=30]        # Tatoeba sentences for a grammar pattern, easiest vocabulary first
//   npm run jobs -- word ru книга                                         # a word card's level and inflection table
//   npm run jobs -- progress                                              # how far each course is
//   npm run jobs -- check jobs/ru/ru-words-0001.json                      # a worker checks its own result until it passes
//   npm run jobs -- ingest [ru|ro]                                        # merges finished results into content/courses/<course>/words.json
//   npm run jobs -- prepare ru [--count=64] [--per-job=16]                # jobs without a session
//   npm run jobs -- status
//
// A job file holds the task, its drafts and the path the answer goes to. Instructions and answer schema are shared
// per course (jobs/<course>/words.instructions.md, words.schema.json), so a worker doing several jobs reads them once.

import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { LANGUAGES } from "../content/languages/index.ts";
import { COURSE_IDS, CourseId, Level, LEVELS, type Draft, type GrammarLesson, type LevelTest, type PlannedText, type ReadingText, type SyllabusLesson, type WordEntry, type WordsFile } from "../content/schema.ts";
import { checkEntries, printIssues } from "./core/check.ts";
import { checkTest, emptyTest, loadTests, pendingSections, saveTests, specId, testAnswerSchemas, testsInstructions, testsTask, toSection, type TestSpec } from "./core/exam.ts";
import { checkText, loadPlan, loadTexts, needsGloss, pendingTexts, readingAnswerSchema, readingInstructions, readingTask, saveTexts, toText } from "./core/reading.ts";
import { checkLesson, grammarAnswerSchema, grammarInstructions, grammarTask, loadGrammar, loadSyllabus, pendingLessons, saveGrammar, searchSentences, toLesson } from "./core/grammar.ts";
import { key } from "./core/wiktionary.ts";
import { answerSchemaFor, coreWords, loadWords, pendingDrafts, saveWords, toEntries, wordsInstructions, wordsTask } from "./core/words.ts";
import { chunk, parseArgs, readJson, ROOT, writeJson } from "./lib.ts";

type Kind = "words" | "grammar" | "texts" | "tests";
type JobBase = { id: string; course: CourseId; instructionsFile: string; outputSchemaFile: string; task: string; outputFile: string };
type WordsJob = JobBase & { kind?: "words"; input: { drafts: Draft[] } };
type GrammarJob = JobBase & { kind: "grammar"; input: { lesson: SyllabusLesson } };
type TextsJob = JobBase & { kind: "texts"; input: { text: PlannedText } };
type TestsJob = JobBase & { kind: "tests"; input: { spec: TestSpec } };
type Job = WordsJob | GrammarJob | TextsJob | TestsJob;
const kindOf = (job: Job): Kind => job.kind ?? "words";

const JOBS = path.join(ROOT, "jobs");
const rel = (p: string) => path.relative(ROOT, p);
const jobDir = (course: CourseId) => path.join(JOBS, course);
const doneDir = (course: CourseId) => path.join(jobDir(course), "done");
const isJobFile = (f: string, kind?: Kind) => new RegExp(`^(${COURSE_IDS.join("|")})-(${kind ?? "words|grammar|texts|tests"})-\\d+\\.json$`).test(f);
const courseTotal = (course: CourseId) => Object.values(LANGUAGES[course].levelTargets).reduce((a, b) => a + b, 0);

function listJobs(course?: CourseId, kind?: Kind): { file: string; job: Job; ready: boolean }[] {
  return (course ? [course] : COURSE_IDS).flatMap((c) => {
    const dir = jobDir(c);
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => isJobFile(f, kind))
      .sort()
      .map((f) => {
        const job = readJson<Job>(path.join(dir, f));
        return { file: path.join(dir, f), job, ready: fs.existsSync(path.join(ROOT, job.outputFile)) };
      });
  });
}

function nextNumber(course: CourseId, kind: Kind = "words") {
  const all = [jobDir(course), doneDir(course)].flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d) : []));
  const nums = all.map((f) => f.match(new RegExp(`^(?:${COURSE_IDS.join("|")})-${kind}-(\\d+)\\.json$`))?.[1]).filter(Boolean).map(Number);
  return nums.length ? Math.max(...nums) + 1 : 1;
}

function prepare(course: CourseId, count: number, perJob: number, only?: Set<string>) {
  const queued = new Set(listJobs(course, "words").flatMap(({ job }) => (job as WordsJob).input.drafts.map((d) => d.id)));
  const todo = pendingDrafts(course, loadWords(course))
    .filter((d) => !queued.has(d.id) && (!only || only.has(d.id)))
    .slice(0, count);
  // Instructions and schema are rewritten on every prepare, so rule changes reach the next jobs.
  const instructions = path.join(jobDir(course), "words.instructions.md");
  const schema = path.join(jobDir(course), "words.schema.json");
  fs.mkdirSync(jobDir(course), { recursive: true });
  fs.writeFileSync(instructions, wordsInstructions(course) + "\n");
  writeJson(schema, z.toJSONSchema(answerSchemaFor(course)));
  let n = nextNumber(course);
  return chunk(todo, perJob).map((drafts) => {
    const id = `${course}-words-${String(n++).padStart(4, "0")}`;
    const job: WordsJob = {
      id,
      course,
      instructionsFile: rel(instructions),
      outputSchemaFile: rel(schema),
      task: wordsTask(course, drafts, loadWords(course).entries),
      outputFile: rel(path.join(jobDir(course), `${id}.result.json`)),
      input: { drafts },
    };
    const file = path.join(jobDir(course), `${id}.json`);
    writeJson(file, job);
    return file;
  });
}

/** One job per grammar lesson of the syllabus that is neither written nor queued. */
function prepareGrammar(course: CourseId, count: number, only?: Set<string>) {
  const queued = new Set(listJobs(course, "grammar").map(({ job }) => (job as GrammarJob).input.lesson.id));
  const todo = pendingLessons(course).filter((l) => !queued.has(l.id) && (!only || only.has(l.id))).slice(0, count);
  const instructions = path.join(jobDir(course), "grammar.instructions.md");
  const schema = path.join(jobDir(course), "grammar.schema.json");
  fs.mkdirSync(jobDir(course), { recursive: true });
  fs.writeFileSync(instructions, grammarInstructions(course) + "\n");
  writeJson(schema, z.toJSONSchema(grammarAnswerSchema));
  let n = nextNumber(course, "grammar");
  return todo.map((lesson) => {
    const id = `${course}-grammar-${String(n++).padStart(4, "0")}`;
    const job: GrammarJob = {
      id,
      course,
      kind: "grammar",
      instructionsFile: rel(instructions),
      outputSchemaFile: rel(schema),
      task: grammarTask(course, lesson),
      outputFile: rel(path.join(jobDir(course), `${id}.result.json`)),
      input: { lesson },
    };
    const file = path.join(jobDir(course), `${id}.json`);
    writeJson(file, job);
    return file;
  });
}

/** Writes a job file per item; instructions and schema are shared per kind (per section for tests). */
function writeJobs<T>(course: CourseId, kind: "texts" | "tests", items: T[], make: (item: T) => { task: string; schema: z.ZodType; schemaName: string; input: unknown }) {
  const instructions = path.join(jobDir(course), `${kind}.instructions.md`);
  fs.mkdirSync(jobDir(course), { recursive: true });
  fs.writeFileSync(instructions, (kind === "texts" ? readingInstructions(course) : testsInstructions(course)) + "\n");
  let n = nextNumber(course, kind);
  return items.map((item) => {
    const { task, schema, schemaName, input } = make(item);
    const schemaFile = path.join(jobDir(course), `${schemaName}.schema.json`);
    writeJson(schemaFile, z.toJSONSchema(schema));
    const id = `${course}-${kind}-${String(n++).padStart(4, "0")}`;
    const job = { id, course, kind, instructionsFile: rel(instructions), outputSchemaFile: rel(schemaFile), task, outputFile: rel(path.join(jobDir(course), `${id}.result.json`)), input } as Job;
    const file = path.join(jobDir(course), `${id}.json`);
    writeJson(file, job);
    return file;
  });
}

function prepareTexts(course: CourseId, count: number, only?: Set<string>) {
  const queued = new Set(listJobs(course, "texts").map(({ job }) => (job as TextsJob).input.text.id));
  const todo = pendingTexts(course).filter((t) => !queued.has(t.id) && (!only || only.has(t.id))).slice(0, count);
  return writeJobs(course, "texts", todo, (text) => ({ task: readingTask(course, text), schema: readingAnswerSchema, schemaName: "texts", input: { text } }));
}

function prepareTests(course: CourseId, count: number, only?: Set<string>) {
  const queued = new Set(listJobs(course, "tests").map(({ job }) => specId(course, (job as TestsJob).input.spec)));
  const todo = pendingSections(course).filter((s) => !queued.has(specId(course, s)) && (!only || only.has(specId(course, s)))).slice(0, count);
  return writeJobs(course, "tests", todo, (spec) => ({ task: testsTask(course, spec), schema: testAnswerSchemas[spec.section], schemaName: `tests.${spec.section}`, input: { spec } }));
}

/** Texts or tests session: merges finished jobs, prepares the next ones and prints one brief per subagent. */
function unitSession(kind: "texts" | "tests", flags: Record<string, string>) {
  const count = Number(flags.count ?? (kind === "texts" ? 10 : 12));
  const perAgent = Number(flags["per-agent"] ?? (kind === "texts" ? 3 : 2));
  const only = flags.only ? new Set(flags.only.split(",")) : undefined;
  for (const course of COURSE_IDS) {
    if (listJobs(course, kind).some((j) => j.ready)) ingest(course);
    const open = listJobs(course, kind);
    if (open.length) {
      console.log(`${course}: ${open.length} unfinished ${kind} jobs from an earlier session; reusing them`);
      continue;
    }
    const mine = only && new Set([...only].filter((id) => id.startsWith(`${course}:`)));
    const created = kind === "texts" ? prepareTexts(course, count, mine) : prepareTests(course, count, mine);
    console.log(`${course}: ${created.length ? `${created.length} ${kind} jobs` : `no ${kind} to write`}`);
  }
  printBriefs(kind, perAgent);
}

/** Grammar session: merges finished lessons, prepares the next ones and prints one brief per subagent. */
function grammarSession(flags: Record<string, string>) {
  const count = Number(flags.lessons ?? 8);
  const perAgent = Number(flags["per-agent"] ?? 2);
  const only = flags.only ? new Set(flags.only.split(",")) : undefined;
  for (const course of COURSE_IDS) {
    if (listJobs(course, "grammar").some((j) => j.ready)) ingest(course);
    const open = listJobs(course, "grammar");
    if (open.length) {
      console.log(`${course}: ${open.length} unfinished lesson jobs from an earlier session; reusing them`);
      continue;
    }
    const created = prepareGrammar(course, count, only && new Set([...only].filter((id) => id.startsWith(`${course}:`))));
    console.log(`${course}: ${created.length ? `${created.length} lessons` : "no lessons to write"}`);
  }
  printBriefs("grammar", perAgent);
}

function printBriefs(kind: Kind, perAgent: number) {
  const bundles = COURSE_IDS.flatMap((course) => chunk(listJobs(course, kind), perAgent).map((b) => b.map((j) => rel(j.file))));
  if (!bundles.length) return console.log("\nNothing to do.");
  console.log(`\nStart ${bundles.length} subagents, all at once, each with this brief:\n`);
  bundles.forEach((files, i) => {
    console.log(`--- agent ${i + 1} ---`);
    console.log(`Work in ${ROOT}. Read tools/WORKER.md and follow it. Your job files, in order:\n${files.join("\n")}\n`);
  });
}

/** Merges finished jobs, prepares the next jobs per course and prints one brief per subagent. */
function session(flags: Record<string, string>) {
  const words = Number(flags.words ?? 256);
  const perJob = Number(flags["per-job"] ?? 16);
  const perAgent = Number(flags["per-agent"] ?? 4);

  for (const course of COURSE_IDS) {
    // Jobs still in the folder after merging are unfinished or failed their check: the next agent fixes them.
    if (listJobs(course, "words").some((j) => j.ready)) ingest(course);
    const open = listJobs(course, "words");
    if (open.length) {
      console.log(`${course}: ${open.length} unfinished jobs from an earlier session; reusing them`);
      continue;
    }
    if (flags.core) {
      // Core words from the official lists, whatever the course size; curation then retires as many weak cards.
      const created = prepare(course, Infinity, perJob, new Set(coreWords(course).keys()));
      console.log(`${course}: ${created.length ? `core words, ${created.length} jobs` : "all core words written"}`);
      continue;
    }
    const missing = courseTotal(course) - loadWords(course).entries.length;
    if (missing <= 0) {
      console.log(`${course}: all ${courseTotal(course)} words written`);
      continue;
    }
    const created = prepare(course, Math.min(words, missing), perJob);
    console.log(`${course}: next ${Math.min(words, missing)} lemmas, ${created.length} jobs`);
  }

  printBriefs("words", perAgent);
}

/** Example sentences of other jobs' results that are already written (parallel workers), by sentence key. */
function siblingSentences(job: Job): Map<string, string> {
  const out = new Map<string, string>();
  for (const { job: other } of listJobs(job.course, "words")) {
    if (other.id === job.id) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(ROOT, other.outputFile), "utf8")) as { entries?: { lemma?: string; examples?: { text?: string }[] }[] };
      for (const e of raw.entries ?? []) for (const x of e.examples ?? []) if (x.text) out.set(key(job.course, x.text), `${other.id} (${e.lemma})`);
    } catch {
      // no result yet, or not valid JSON: nothing to compare with
    }
  }
  return out;
}

/**
 * Parses and checks a job's result. Returns entries and dropped lemmas on success, or null after printing the problems.
 * A worker's check ("worker") also rejects sentences used by other workers' results; when merging ("ingest"), a sentence
 * that another job of the same session already added is only a warning, so the job is not lost; the session fixes it.
 */
function readResult(job: Job): unknown | null {
  const out = path.join(ROOT, job.outputFile);
  if (!fs.existsSync(out)) {
    console.log(`${job.id}: no result yet (${job.outputFile})`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(out, "utf8"));
  } catch (error) {
    console.log(`${job.id}: ERROR result is not valid JSON: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

/** Parses and checks a grammar job's result; returns the lesson on success, or null after printing the problems. */
function checkGrammarJob(job: GrammarJob, verbose: boolean): GrammarLesson | null {
  const raw = readResult(job);
  if (raw === null) return null;
  const parsed = grammarAnswerSchema.safeParse(raw);
  if (!parsed.success) {
    console.log(`${job.id}: ERROR answer does not match the schema:`);
    for (const i of parsed.error.issues.slice(0, 10)) console.log(`  ${i.path.join(".")}: ${i.message}`);
    return null;
  }
  const { lesson, errors } = toLesson(job.course, job.input.lesson, parsed.data);
  const checked = checkLesson(job.course, lesson, loadGrammar(job.course).lessons);
  errors.push(...checked.errors);
  console.log(`${job.id} (${lesson.id}): ${lesson.sections.length} sections, ${lesson.exercises.length} exercises, ${errors.length} errors, ${checked.warnings.length} warnings`);
  printIssues(errors, checked.warnings, verbose);
  return errors.length ? null : lesson;
}

function checkTextsJob(job: TextsJob, verbose: boolean): ReadingText | null {
  const raw = readResult(job);
  if (raw === null) return null;
  const parsed = readingAnswerSchema.safeParse(raw);
  if (!parsed.success) {
    console.log(`${job.id}: ERROR answer does not match the schema:`);
    for (const i of parsed.error.issues.slice(0, 10)) console.log(`  ${i.path.join(".")}: ${i.message}`);
    return null;
  }
  const text = toText(job.course, job.input.text, parsed.data);
  const { errors, warnings } = checkText(job.course, text);
  const words = text.sentences.flatMap((s) => s.text.split(/\s+/)).length;
  console.log(`${job.id} (${text.id}): ${text.sentences.length} sentences, ~${words} words, ${text.glossary.length} glossed, ${text.questions.length} questions, ${errors.length} errors, ${warnings.length} warnings`);
  printIssues(errors, warnings, verbose);
  return errors.length ? null : text;
}

function checkTestsJob(job: TestsJob, verbose: boolean): Partial<LevelTest> | null {
  const raw = readResult(job);
  if (raw === null) return null;
  const { spec } = job.input;
  const parsed = testAnswerSchemas[spec.section].safeParse(raw);
  if (!parsed.success) {
    console.log(`${job.id}: ERROR answer does not match the schema:`);
    for (const i of parsed.error.issues.slice(0, 10)) console.log(`  ${i.path.join(".")}: ${i.message}`);
    return null;
  }
  const section = toSection(job.course, spec, parsed.data);
  const { errors, warnings } = checkTest(job.course, { ...emptyTest(job.course, spec.level), ...section });
  console.log(`${job.id} (${specId(job.course, spec)}): ${errors.length} errors, ${warnings.length} warnings`);
  printIssues(errors, warnings, verbose);
  return errors.length ? null : section;
}

function checkJob(job: WordsJob, verbose: boolean, mode: "worker" | "ingest" = "worker"): { entries: WordEntry[]; dropped: WordsFile["dropped"] } | null {
  const raw = readResult(job);
  if (raw === null) return null;
  const parsed = answerSchemaFor(job.course).safeParse(raw);
  if (!parsed.success) {
    console.log(`${job.id}: ERROR answer does not match the schema:`);
    for (const i of parsed.error.issues.slice(0, 10)) console.log(`  ${i.path.join(".")}: ${i.message}`);
    return null;
  }
  const { entries, dropped, errors } = toEntries(job.course, job.input.drafts, parsed.data.entries);
  const checked = checkEntries(job.course, entries);
  errors.push(...checked.errors);
  // Example sentences must also be new compared with the words already in the course.
  const existing = new Map<string, string>();
  for (const e of loadWords(job.course).entries) for (const x of e.examples) existing.set(key(job.course, x.text), e.id);
  const siblings = mode === "worker" ? siblingSentences(job) : new Map<string, string>();
  for (const e of entries) {
    for (const x of e.examples) {
      const k = key(job.course, x.text);
      const other = existing.get(k);
      if (other && other !== e.id) (mode === "worker" ? errors : checked.warnings).push({ id: e.id, msg: `example already used in ${other}, use a different one: "${x.text}"` });
      const sibling = siblings.get(k);
      if (sibling) errors.push({ id: e.id, msg: `example already used by another worker in ${sibling}, use a different one: "${x.text}"` });
    }
  }
  console.log(`${job.id}: ${entries.length} entries, ${dropped.length} dropped, ${errors.length} errors, ${checked.warnings.length} warnings`);
  printIssues(errors, checked.warnings, verbose);
  return errors.length ? null : { entries, dropped };
}

function moveToDone(file: string, job: Job) {
  fs.mkdirSync(doneDir(job.course), { recursive: true });
  fs.renameSync(file, path.join(doneDir(job.course), path.basename(file)));
  fs.renameSync(path.join(ROOT, job.outputFile), path.join(doneDir(job.course), path.basename(job.outputFile)));
}

function ingestGrammar(course: CourseId) {
  const ready = listJobs(course, "grammar").filter((j) => j.ready);
  if (!ready.length) return;
  const grammar = loadGrammar(course);
  let added = 0;
  for (const j of ready) {
    const lesson = checkGrammarJob(j.job as GrammarJob, false);
    if (!lesson) continue;
    grammar.lessons = [...grammar.lessons.filter((l) => l.id !== lesson.id), lesson];
    saveGrammar(course, grammar);
    moveToDone(j.file, j.job);
    added++;
  }
  console.log(`${course}: added ${added} lessons; grammar.json now has ${grammar.lessons.length} of ${loadSyllabus(course).lessons.length}`);
}

function ingestTexts(course: CourseId) {
  const ready = listJobs(course, "texts").filter((j) => j.ready);
  if (!ready.length) return;
  const texts = loadTexts(course);
  let added = 0;
  for (const j of ready) {
    const text = checkTextsJob(j.job as TextsJob, false);
    if (!text) continue;
    texts.texts = [...texts.texts.filter((t) => t.id !== text.id), text];
    saveTexts(course, texts);
    moveToDone(j.file, j.job);
    added++;
  }
  console.log(`${course}: added ${added} texts; texts.json now has ${texts.texts.length} of ${loadPlan(course).texts.length}`);
}

function ingestTests(course: CourseId) {
  const ready = listJobs(course, "tests").filter((j) => j.ready);
  if (!ready.length) return;
  const tests = loadTests(course);
  let added = 0;
  for (const j of ready) {
    const section = checkTestsJob(j.job as TestsJob, false);
    if (!section) continue;
    const { level } = (j.job as TestsJob).input.spec;
    const current = tests.tests.find((t) => t.level === level) ?? emptyTest(course, level);
    tests.tests = [...tests.tests.filter((t) => t.level !== level), { ...current, ...section }];
    saveTests(course, tests);
    moveToDone(j.file, j.job);
    added++;
  }
  console.log(`${course}: added ${added} test sections; ${pendingSections(course).length} sections still to write`);
}

function ingest(course: CourseId) {
  ingestGrammar(course);
  ingestTexts(course);
  ingestTests(course);
  const ready = listJobs(course, "words").filter((j) => j.ready);
  if (!ready.length) return;
  const words = loadWords(course);
  const have = new Set([...words.entries.map((e) => e.id), ...words.dropped.map((d) => d.id)]);
  let added = 0;
  let droppedCount = 0;
  for (const j of ready) {
    const result = checkJob(j.job as WordsJob, false, "ingest");
    if (!result) continue;
    for (const e of result.entries) if (!have.has(e.id)) (words.entries.push(e), have.add(e.id), added++);
    for (const d of result.dropped) if (!have.has(d.id)) (words.dropped.push(d), have.add(d.id), droppedCount++);
    saveWords(course, words); // the next job's duplicate check sees this one's sentences
    moveToDone(j.file, j.job);
  }
  console.log(`${course}: added ${added} entries, dropped ${droppedCount} lemmas; words.json now has ${words.entries.length}`);
}

function progress() {
  for (const course of COURSE_IDS) {
    const { entries, dropped } = loadWords(course);
    const targets = LANGUAGES[course].levelTargets;
    const perLevel = LEVELS.map((l) => `${l} ${entries.filter((e) => e.level === l).length}/${targets[l]}`).join(", ");
    const jobs = listJobs(course);
    const lessons = loadGrammar(course).lessons.length;
    console.log(
      `${LANGUAGES[course].name}: words ${entries.length}/${courseTotal(course)} (${perLevel}), ${dropped.length} lemmas dropped; ` +
        `grammar lessons ${lessons}/${loadSyllabus(course).lessons.length}; texts ${loadTexts(course).texts.length}/${loadPlan(course).texts.length}; ` +
        `test sections ${LEVELS.length * 4 - pendingSections(course).length}/${LEVELS.length * 4}; jobs pending ${jobs.filter((j) => !j.ready).length}, ready ${jobs.filter((j) => j.ready).length}`,
    );
  }
}

const { flags, rest } = parseArgs();
const [command, ...args] = rest;
switch (command) {
  case "session":
    if (flags.grammar) grammarSession(flags);
    else if (flags.texts) unitSession("texts", flags);
    else if (flags.tests) unitSession("tests", flags);
    else session(flags);
    break;
  case "sentences": {
    const course = CourseId.parse(args[0]);
    const level = Level.parse(flags.level ?? "B1");
    const { total, hits } = searchSentences(course, args[1], level, Number(flags.limit ?? 30));
    console.log(`${total} sentences match; easiest first (words above ${level} in brackets, * = already used in the course):`);
    for (const h of hits) console.log(`${h.used ? "*" : ""}[${h.id}] ${h.text} | ${h.en}${h.above.length ? `  (${h.above.join(", ")})` : ""}`);
    break;
  }
  case "vocab": {
    const course = CourseId.parse(args[0]);
    const level = Level.parse(args[1]);
    const text = args.slice(2).join(" ");
    const words = needsGloss(course, text, level, "guess");
    const names = needsGloss(course, text, level, []).filter((w) => !words.includes(w));
    console.log(words.length ? `Above ${level} or not in the course (gloss or replace): ${[...new Set(words)].join(", ")}` : `All words at or below ${level}.`);
    if (names.length) console.log(`Capitalised words outside the course, treated as names here (in a reading text: list real names in "names", gloss the rest): ${[...new Set(names)].join(", ")}`);
    break;
  }
  case "word": {
    const course = CourseId.parse(args[0]);
    const found = loadWords(course).entries.filter((e) => key(course, e.lemma) === key(course, args[1] ?? ""));
    if (!found.length) console.log(`"${args[1]}" is not a word card in the ${course} course`);
    for (const e of found) console.log(`${e.stressed ?? e.lemma} (${e.pos}, ${e.level}): ${e.translations.join(", ")}\n${JSON.stringify(e.forms)}`);
    break;
  }
  case "progress":
    progress();
    break;
  case "prepare": {
    const created = prepare(CourseId.parse(args[0]), Number(flags.count ?? 64), Number(flags["per-job"] ?? 16));
    console.log(created.length ? created.map(rel).join("\n") : "Nothing to prepare.");
    break;
  }
  case "status":
    for (const { file, ready } of listJobs(args[0] ? CourseId.parse(args[0]) : undefined)) console.log(`${ready ? "ready  " : "pending"} ${rel(file)}`);
    break;
  case "check": {
    const job = readJson<Job>(path.resolve(args[0]));
    const ok =
      job.kind === "grammar" ? checkGrammarJob(job, true) : job.kind === "texts" ? checkTextsJob(job, true) : job.kind === "tests" ? checkTestsJob(job, true) : checkJob(job, true);
    process.exit(ok ? 0 : 1);
  }
  case "ingest":
    for (const c of args.length ? args.map((a) => CourseId.parse(a)) : COURSE_IDS) ingest(c);
    break;
  default:
    console.log("Usage: npm run jobs -- session [--core|--grammar|--texts|--tests] | progress | check <job.json> | ingest [course] | prepare <course> | status | sentences <course> <regex> | word <course> <lemma>");
    process.exit(1);
}
