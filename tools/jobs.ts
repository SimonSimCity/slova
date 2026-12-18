// Job files: the AI part of the pipeline, done by any Claude worker (for example Claude Code subagents).
// The lexicon drafts (npm run build:lexicon) already hold forms, stress, IPA and example candidates;
// a worker writes the English explanations, picks examples, sets level and tags, or drops the lemma.
//
//   npm run jobs -- session [--words=256] [--per-job=16] [--per-agent=4]  # next session: prepares jobs, prints one brief per subagent
//   npm run jobs -- session --core                                        # jobs for the core words of content/courses/<course>/core.txt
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
import { COURSES } from "../content/courses.ts";
import { COURSE_IDS, CourseId, LEVELS, type Draft, type WordEntry, type WordsFile } from "../content/schema.ts";
import { checkEntries, printIssues } from "./core/check.ts";
import { key } from "./core/wiktionary.ts";
import { answerSchemaFor, coreWords, loadWords, pendingDrafts, saveWords, toEntries, wordsInstructions, wordsTask } from "./core/words.ts";
import { chunk, parseArgs, readJson, ROOT, writeJson } from "./lib.ts";

type Job = {
  id: string;
  course: CourseId;
  instructionsFile: string;
  outputSchemaFile: string;
  task: string;
  outputFile: string;
  input: { drafts: Draft[] };
};

const JOBS = path.join(ROOT, "jobs");
const rel = (p: string) => path.relative(ROOT, p);
const jobDir = (course: CourseId) => path.join(JOBS, course);
const doneDir = (course: CourseId) => path.join(jobDir(course), "done");
const isJobFile = (f: string) => /^(ru|ro)-words-\d+\.json$/.test(f);
const courseTotal = (course: CourseId) => Object.values(COURSES[course].levelTargets).reduce((a, b) => a + b, 0);

function listJobs(course?: CourseId): { file: string; job: Job; ready: boolean }[] {
  return (course ? [course] : COURSE_IDS).flatMap((c) => {
    const dir = jobDir(c);
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter(isJobFile)
      .sort()
      .map((f) => {
        const job = readJson<Job>(path.join(dir, f));
        return { file: path.join(dir, f), job, ready: fs.existsSync(path.join(ROOT, job.outputFile)) };
      });
  });
}

function nextNumber(course: CourseId) {
  const all = [jobDir(course), doneDir(course)].flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d) : []));
  const nums = all.map((f) => f.match(/^(?:ru|ro)-words-(\d+)\.json$/)?.[1]).filter(Boolean).map(Number);
  return nums.length ? Math.max(...nums) + 1 : 1;
}

function prepare(course: CourseId, count: number, perJob: number, only?: Set<string>) {
  const queued = new Set(listJobs(course).flatMap(({ job }) => job.input.drafts.map((d) => d.id)));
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
    const job: Job = {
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

/** Merges finished jobs, prepares the next jobs per course and prints one brief per subagent. */
function session(flags: Record<string, string>) {
  const words = Number(flags.words ?? 256);
  const perJob = Number(flags["per-job"] ?? 16);
  const perAgent = Number(flags["per-agent"] ?? 4);

  for (const course of COURSE_IDS) {
    // Jobs still in the folder after merging are unfinished or failed their check: the next agent fixes them.
    if (listJobs(course).some((j) => j.ready)) ingest(course);
    const open = listJobs(course);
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

  const bundles = COURSE_IDS.flatMap((course) => chunk(listJobs(course), perAgent).map((b) => b.map((j) => rel(j.file))));
  if (!bundles.length) return console.log("\nNothing to do.");
  console.log(`\nStart ${bundles.length} subagents, all at once, each with this brief:\n`);
  bundles.forEach((files, i) => {
    console.log(`--- agent ${i + 1} ---`);
    console.log(`Work in ${ROOT}. Read tools/WORKER.md and follow it. Your job files, in order:\n${files.join("\n")}\n`);
  });
}

/** Example sentences of other jobs' results that are already written (parallel workers), by sentence key. */
function siblingSentences(job: Job): Map<string, string> {
  const out = new Map<string, string>();
  for (const { job: other } of listJobs(job.course)) {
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
function checkJob(job: Job, verbose: boolean, mode: "worker" | "ingest" = "worker"): { entries: WordEntry[]; dropped: WordsFile["dropped"] } | null {
  const out = path.join(ROOT, job.outputFile);
  if (!fs.existsSync(out)) {
    console.log(`${job.id}: no result yet (${job.outputFile})`);
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(out, "utf8"));
  } catch (error) {
    console.log(`${job.id}: ERROR result is not valid JSON: ${error instanceof Error ? error.message : error}`);
    return null;
  }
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

function ingest(course: CourseId) {
  const ready = listJobs(course).filter((j) => j.ready);
  if (!ready.length) return;
  const words = loadWords(course);
  const have = new Set([...words.entries.map((e) => e.id), ...words.dropped.map((d) => d.id)]);
  let added = 0;
  let droppedCount = 0;
  for (const j of ready) {
    const result = checkJob(j.job, false, "ingest");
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
    const targets = COURSES[course].levelTargets;
    const perLevel = LEVELS.map((l) => `${l} ${entries.filter((e) => e.level === l).length}/${targets[l]}`).join(", ");
    const jobs = listJobs(course);
    console.log(
      `${COURSES[course].name}: words ${entries.length}/${courseTotal(course)} (${perLevel}), ${dropped.length} lemmas dropped; ` +
        `jobs pending ${jobs.filter((j) => !j.ready).length}, ready ${jobs.filter((j) => j.ready).length}`,
    );
  }
}

const { flags, rest } = parseArgs();
const [command, ...args] = rest;
switch (command) {
  case "session":
    session(flags);
    break;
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
    process.exit(checkJob(job, true) ? 0 : 1);
  }
  case "ingest":
    for (const c of args.length ? args.map((a) => CourseId.parse(a)) : COURSE_IDS) ingest(c);
    break;
  default:
    console.log("Usage: npm run jobs -- session | progress | check <job.json> | ingest [course] | prepare <course> | status");
    process.exit(1);
}
