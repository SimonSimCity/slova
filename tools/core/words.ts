// Word step: what the worker is asked, the answer format, and how an answer plus the Wiktionary draft
// become a stored entry. Used by the job runner.

import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { SHARED_GUIDE, SOURCES } from "../../content/courses.ts";
import { LANGUAGES } from "../../content/languages/index.ts";
import { formsSchemaFor, Level, Pos, Tag, TAGS, type CourseId, type Draft, type Example, type WordEntry, type WordsFile } from "../../content/schema.ts";
import { TOOLS } from "../languages/index.ts";
import { buildDir, courseDir, readJson, wordId, writeJson } from "../lib.ts";
import { normalizeText, stripStress } from "../text.ts";
import type { Issue } from "./check.ts";

// ---------- answer format ----------

function answerEntry(course: CourseId) {
  const id = { lemma: z.string(), pos: Pos };
  return z.discriminatedUnion("keep", [
    z.object({ ...id, keep: z.literal(false), reason: z.string().describe("Why the lemma is left out of the course") }),
    z.object({
      ...id,
      keep: z.literal(true),
      correctPos: Pos.nullable()
        .optional()
        .describe("Only when Wiktionary files the word under a part of speech learners would not use it as (an adjective or adverb filed as a noun, an interjection filed as a noun): the right one. Else null"),
      level: Level,
      translations: z.array(z.string()).describe("1-4 English translations, most common first"),
      explanation: z.string(),
      confusions: z.string().nullable(),
      mnemonic: z.string().nullable(),
      pronunciation: z.object({
        simple: z.string(),
        ipa: z.string().nullable().describe("Only when the task says Wiktionary has no IPA; else null"),
      }),
      government: z.string().nullable().describe(TOOLS[course].government ?? "Always null"),
      forms: formsSchemaFor(course).nullable().describe("Only when the task says the lemma has no inflection table, or the given table belongs to a different homograph; else null"),
      examples: z.array(
        z.object({
          tatoeba: z.number().nullable().describe("Id of the Tatoeba candidate used, or null for your own sentence"),
          text: z.string(),
          en: z.string(),
          level: Level,
        }),
      ),
      tags: z.array(Tag),
    }),
  ]);
}
export const answerSchemaFor = (course: CourseId) => z.object({ entries: z.array(answerEntry(course)) });
type Answer = z.infer<ReturnType<typeof answerEntry>>;

// ---------- instructions and task ----------

export function wordsInstructions(course: CourseId) {
  const tags = Object.entries(TAGS).map(([id, label]) => `${id} (${label})`).join(", ");
  return `${SHARED_GUIDE}\n\nAllowed tags: ${tags}\n\n${LANGUAGES[course].styleGuide}`;
}

/**
 * content/courses/<course>/core.txt: core words from the official lists that subtitles under-count, one "lemma pos" per
 * line; a "# --- A1 ---" style header gives the level of the lines below it. Keys are lexicon ids (course:lemma:pos).
 */
export function coreWords(course: CourseId): Map<string, Level | null> {
  const file = path.join(courseDir(course), "core.txt");
  const out = new Map<string, Level | null>();
  if (!fs.existsSync(file)) return out;
  let level: Level | null = null;
  for (const raw of fs.readFileSync(file, "utf8").split("\n")) {
    const header = raw.match(/^#\s*---\s*(A1|A2|B1)\b/);
    if (header) level = header[1] as Level;
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const cut = line.lastIndexOf(" ");
    out.set(`${course}:${line.slice(0, cut).normalize("NFC")}:${line.slice(cut + 1)}`, level);
  }
  return out;
}

export function suggestedLevel(course: CourseId, rank: number): Level {
  const t = LANGUAGES[course].levelTargets;
  if (rank <= t.A1) return "A1";
  if (rank <= t.A1 + t.A2) return "A2";
  return "B1";
}

/** Inflection table as one readable line. */
function flatForms(forms: object): string {
  return Object.entries(forms)
    .filter(([k]) => k !== "kind")
    .map(([k, v]) => `${k}: ${v && typeof v === "object" ? `{${flatForms(v)}}` : v}`)
    .join(", ");
}

/** `existing`: entries already in the course, so a worker sees when a lemma already has a card under another part of speech. */
export function wordsTask(course: CourseId, drafts: Draft[], existing: { lemma: string; pos: string; translations: string[] }[] = []) {
  const core = coreWords(course);
  const blocks = drafts.map((d, i) => {
    const same = existing.filter((e) => e.lemma === d.lemma && e.pos !== d.pos);
    const inflects = d.pos === "noun" || d.pos === "verb" || d.pos === "adj";
    const isCore = core.has(d.id);
    const lines = [
      `### ${i + 1}. lemma "${d.lemma}", pos ${d.pos}, rank ${d.rank}, suggested level ${isCore ? (core.get(d.id) ?? "A1 or A2, by how basic it is") : suggestedLevel(course, d.rank)}`,
      isCore
        ? `Core word from the official ${LANGUAGES[course].official.coreLists} lists: subtitles under-count it, so ignore the rank. Keep it unless it is the same word as an existing card.`
        : null,
      LANGUAGES[course].stress ? `Stressed: ${d.stressed}` : null,
      d.ipa ? `IPA (Wiktionary): ${d.ipa}` : `IPA: none in Wiktionary; write pronunciation.ipa yourself`,
      `Wiktionary senses: ${d.glosses.join(" | ") || "(none)"}`,
      d.forms
        ? inflects ? `Forms (from Wiktionary, already done): ${flatForms(d.forms)}` : null
        : inflects ? `Forms: NONE in Wiktionary; write "forms" yourself (a predicative-only word like надо may use {"kind":"none"})` : null,
      d.seen.length ? `Seen in subtitles as: ${d.seen.join(", ")}` : null,
      same.length ? `Already in the course: ${same.map((e) => `${e.lemma} (${e.pos}): ${e.translations.join(", ")}`).join("; ")}. Drop this lemma if it is the same word (one card per word).` : null,
      `Tatoeba candidates:${d.candidates.length ? "" : " none, write your own examples"}`,
      ...d.candidates.map((c) => `  [${c.id}] ${c.text} | ${c.en}`),
    ];
    return lines.filter((l) => l !== null).join("\n");
  });
  return `Write one entry for each of these ${drafts.length} lemmas, in this order (keep: false for lemmas that do not belong in the course):\n\n${blocks.join("\n\n")}`;
}

// ---------- answer + draft → entry ----------

/** Letters only, no accents, lower case: Tatoeba text with added stress marks or fixed diacritics still matches. */
// Same as grammar.ts: Turkish fixes may also turn i into ı and add the apostrophe before a name's suffix.
const loose = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ş", "s").replaceAll("ţ", "t").replaceAll("ı", "i").replace(/['’]/g, "");

export function toEntries(course: CourseId, drafts: Draft[], answers: Answer[]) {
  const errors: Issue[] = [];
  const entries: WordEntry[] = [];
  const dropped: WordsFile["dropped"] = [];
  if (answers.length !== drafts.length) {
    errors.push({ id: "answer", msg: `expected ${drafts.length} entries, got ${answers.length}` });
    return { entries, dropped, errors };
  }
  answers.forEach((raw, i) => {
    const d = drafts[i];
    const a = JSON.parse(normalizeText(course, JSON.stringify(raw))) as Answer;
    const err = (msg: string) => errors.push({ id: d.id, msg });
    if (stripStress(a.lemma) !== d.lemma || a.pos !== d.pos) return err(`entry ${i + 1} is "${a.lemma}" (${a.pos}), expected "${d.lemma}" (${d.pos})`);
    if (!a.keep) return void dropped.push({ id: d.id, reason: a.reason });

    // A corrected part of speech gives the card its own id; the lexicon's id is recorded as handled.
    const pos = a.correctPos && a.correctPos !== d.pos ? a.correctPos : d.pos;
    const id = pos === d.pos ? d.id : wordId(course, d.lemma, pos);
    if (pos !== d.pos) dropped.push({ id: d.id, reason: `part of speech corrected: the card is ${id}` });
    const tablePos = TOOLS[course].tablePos ?? ["noun", "verb", "adj"];

    // A worker's table replaces Wiktionary's only when it lacks one, or when Wiktionary's belongs to a homograph (bar "pressure unit").
    let forms = pos !== d.pos ? (a.forms ?? (tablePos.includes(pos) ? null : { kind: "none" as const })) : (a.forms ?? d.forms);
    if (!forms) return err(pos !== d.pos ? `the corrected part of speech ${pos} has a table: write "forms"` : `no inflection table in Wiktionary: write "forms"`);
    if (pos === d.pos && d.forms && a.forms && a.forms.kind !== d.forms.kind) err(`"forms" is a ${a.forms.kind} table, but the lemma's table is ${d.forms.kind}`);
    if ("government" in forms) forms = { ...forms, government: a.government };
    else if (a.government) err(`"government" is only for Russian verbs; set it to null`);

    const ipa = d.ipa ?? a.pronunciation.ipa;
    if (!ipa) err(`no IPA in Wiktionary: write pronunciation.ipa`);

    const examples: Example[] = a.examples.map((x) => {
      if (x.tatoeba === null) return { text: x.text, en: x.en, level: x.level, source: null };
      const c = d.candidates.find((c) => c.id === x.tatoeba);
      if (!c) err(`example ${x.tatoeba} is not one of this lemma's Tatoeba candidates`);
      else if (loose(c.text) !== loose(x.text)) err(`example ${x.tatoeba} differs from the Tatoeba sentence; copy it exactly (only stress marks/diacritics may change) or set tatoeba to null: "${c.text}"`);
      return { text: x.text, en: x.en, level: x.level, source: `tatoeba:${x.tatoeba}` };
    });

    entries.push({
      id,
      rank: d.rank,
      lemma: d.lemma,
      stressed: LANGUAGES[course].stress ? d.stressed : null,
      pos,
      level: a.level,
      translations: a.translations,
      explanation: a.explanation,
      confusions: a.confusions,
      mnemonic: a.mnemonic,
      pronunciation: { simple: a.pronunciation.simple, ipa: ipa ?? "" },
      forms,
      examples,
      tags: a.tags,
    } as WordEntry);
  });
  return { entries, dropped, errors };
}

// ---------- stores ----------

export function loadDrafts(course: CourseId): Draft[] {
  const file = path.join(buildDir(course), "lexicon.json");
  if (!fs.existsSync(file)) throw new Error(`Missing ${path.relative(process.cwd(), file)}; run npm run fetch:sources && npm run build:lexicon`);
  return readJson<{ lemmas: Draft[] }>(file).lemmas;
}

export function loadWords(course: CourseId): WordsFile {
  const file = path.join(courseDir(course), "words.json");
  if (fs.existsSync(file)) return readJson<WordsFile>(file);
  return { schemaVersion: 2, course, datasetVersion: "0.2.0", sources: SOURCES, tags: TAGS, entries: [], dropped: [] };
}

export function saveWords(course: CourseId, words: WordsFile) {
  words.entries.sort((a, b) => a.rank - b.rank);
  writeJson(path.join(courseDir(course), "words.json"), words);
}

/** Drafts in rank order that are neither written nor dropped. */
export function pendingDrafts(course: CourseId, words: WordsFile): Draft[] {
  const done = new Set([...words.entries.map((e) => e.id), ...words.dropped.map((d) => d.id)]);
  return loadDrafts(course).filter((d) => !done.has(d.id));
}
