// Builds the lexicon drafts the workers start from: a frequency-ranked lemma list with Wiktionary
// senses, inflection tables, stress and IPA, plus Tatoeba example candidates. No AI involved.
//
// Usage: npm run build:lexicon -- [ru|ro] [--forms=12000] [--keep=3200]
// Input:  content/sources/ (npm run fetch:sources)
// Output: content/build/<course>/lexicon.json  the drafts, ranked
//         content/build/<course>/dict.tsv      every written form Wiktionary knows (Russian: with stress), for the checker
//         content/build/<course>/lemmas.tsv    written form → kept lemmas it can belong to
//         content/build/<course>/sentences.tsv every Tatoeba sentence with an English translation (id, text, English)
// Also kept: content/courses/<course>/core.txt, core words from the official lists, whatever their frequency.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { LANGUAGES } from "../content/languages/index.ts";
import type { CourseId, Draft, Pos } from "../content/schema.ts";
import { allForms, canonical, ownForms, glossesOf, ipaOf, key, mapPos, referredLemmas, usableSenses, validHeadword, type KEntry } from "./core/wiktionary.ts";
import { TOOLS } from "./languages/index.ts";
import { coreWords } from "./core/words.ts";
import { buildDir, coursesFromArgs, parseArgs, sourcesDir, wordId, writeJson } from "./lib.ts";

const { flags, rest } = parseArgs();
const FORMS = Number(flags.forms ?? 12000);
const KEEP = Number(flags.keep ?? 3200);
const CANDIDATES = 8;

async function* lines(file: string) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) if (line) yield line;
}

const plain = (s: string) => s.normalize("NFD").replace(/[́̀]/g, "").normalize("NFC");
const lemmaWord = (course: CourseId, w: string) => LANGUAGES[course].spelling(plain(w));
const wordsOf = (text: string) => text.match(/[\p{L}́]+(?:-[\p{L}́]+)*/gu) ?? [];

function readFrequency(course: CourseId, limit: number) {
  const merged = new Map<string, number>();
  for (const line of fs.readFileSync(path.join(sourcesDir(), `${course}_50k.txt`), "utf8").split("\n")) {
    const [raw, n] = line.trim().split(" ");
    if (!raw || !n || !/^\p{L}+(-\p{L}+)?$/u.test(raw)) continue;
    const k = key(course, raw);
    merged.set(k, (merged.get(k) ?? 0) + Number(n));
    if (merged.size >= limit) break;
  }
  return merged;
}

async function build(course: CourseId) {
  const lang = LANGUAGES[course];
  const tools = TOOLS[course];
  const kaikki = path.join(sourcesDir(), "kaikki", `${course}.jsonl`);
  const t0 = Date.now();

  // Pass 1: which written forms point to which lemmas; which lemmas are usable; the spelling dictionary.
  const formmap = new Map<string, Set<string>>();
  const valid = new Set<string>();
  const dict = new Map<string, Set<string>>();
  const participles = new Set<string>(); // verb participle forms: no headword bonus for a noun/adj spelled the same (văzut, fost)
  const link = (form: string, lemmaKey: string) => {
    const k = key(course, form);
    if (!formmap.has(k)) formmap.set(k, new Set());
    formmap.get(k)!.add(lemmaKey);
  };
  const spell = (form: string) => {
    const k = key(course, form);
    if (!dict.has(k)) dict.set(k, new Set());
    dict.get(k)!.add(tools.written(lang.lower(form)));
  };
  // Core words are taken even when Wiktionary marks all their senses unusable: some tags are wrong (nimic "nothing"
  // is tagged obsolete) and feminine job nouns are listed only as "female equivalent of" the masculine (colegă, șefă).
  const coreKeys = new Set([...coreWords(course).keys()].map((id) => `${lemmaWord(course, id.split(":")[1])}|${id.split(":")[2]}`));
  const sensesOf = (e: KEntry, lk: string) => {
    const usable = usableSenses(e);
    return usable.length || !coreKeys.has(lk) ? usable : (e.senses ?? []).filter((s) => s.glosses?.length);
  };
  for await (const line of lines(kaikki)) {
    const e = JSON.parse(line) as KEntry;
    if (e.lang_code !== course) continue;
    const forms = allForms(course, e);
    const head = lang.stress ? (canonical(e) ?? e.word) : e.word;
    if (validHeadword(course, e.word) && !head.includes(" ")) spell(head);
    // Multi-word forms (Romanian "să rezolve", Russian "бу́ду чита́ть"): each word counts; table labels like "1st conjugation" do not.
    for (const f of forms) if (!/\d|conjugation|declension/.test(f.form)) for (const w of f.form.split(" ")) if (w) spell(w);
    const pos = mapPos(e.pos);
    if (!pos) continue;
    const word = lemmaWord(course, e.word);
    for (const target of referredLemmas(e)) link(word, `${lemmaWord(course, target)}|${pos}`);
    const lk = `${word}|${pos}`;
    if (!validHeadword(course, word) || !sensesOf(e, lk).length) continue;
    valid.add(lk);
    link(word, lk);
    for (const f of ownForms(course, e)) if (!f.form.includes(" ")) link(f.form, lk);
    if (pos === "verb") for (const f of forms) if (f.tags?.includes("participle")) participles.add(key(course, f.form));
  }
  console.log(`${course}: Wiktionary pass 1 in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${valid.size} usable lemmas, ${dict.size} written forms`);

  // Rank: subtitle counts per lemma. An ambiguous form's count is shared among its lemmas in proportion to
  // their current scores (a few EM rounds), so "стали" mostly counts for стать, not for сталь.
  const freq = readFrequency(course, FORMS);
  // One-letter forms only count for a lemma spelled that way (subtitle "п" is not параграф).
  const cands = [...freq].map(([form, count]) => ({
    form,
    count,
    lemmas: [...(formmap.get(form) ?? [])].filter((l) => valid.has(l) && (form.length > 1 || key(course, l.split("|")[0]) === form) && !(l.endsWith("|noun") && l.split("|")[0].length === 1)),
  }));
  let score = new Map<string, number>();
  for (let round = 0; round < 8; round++) {
    const next = new Map<string, number>();
    for (const c of cands) {
      // A form that is itself the lemma's headword (cine → cine, not the plural of cină) is the likelier reading.
      // Not for the parts of speech a language excludes (Romanian verbs, see tools/languages/ro.ts).
      const bonus = (l: string) => key(course, l.split("|")[0]) === c.form && !participles.has(c.form) && !tools.noHeadwordBonus?.includes(l.split("|")[1] as Pos);
      const weights = c.lemmas.map((l) => (bonus(l) ? 10 : 1) * (round === 0 ? 1 : (score.get(l) ?? 0) + 1e-9));
      const sum = weights.reduce((a, b) => a + b, 0);
      c.lemmas.forEach((l, i) => next.set(l, (next.get(l) ?? 0) + (c.count * weights[i]) / sum));
    }
    score = next;
  }
  const ranked = [...score].sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, KEEP);
  const topSet = new Map(top.map(([lk, count], i) => [lk, { rank: i + 1, count: Math.round(count) }]));
  // Core words from the official lists are kept even below the cut-off: subtitles under-count everyday words
  // (colours, months, food), so they would never come up by frequency alone.
  const rankOf = new Map(ranked.map(([lk], i) => [lk, i + 1]));
  const unknownCore: string[] = [];
  for (const id of coreWords(course).keys()) {
    const [, lemma, pos] = id.split(":");
    const lk = `${lemmaWord(course, lemma)}|${pos}`;
    if (topSet.has(lk)) continue;
    if (!valid.has(lk)) unknownCore.push(lk);
    else topSet.set(lk, { rank: rankOf.get(lk) ?? ranked.length + 1, count: Math.round(score.get(lk) ?? 0) });
  }
  if (unknownCore.length) console.log(`${course}: core words not in Wiktionary with that part of speech: ${unknownCore.join(", ")}`);
  const seen = new Map<string, string[]>();
  for (const c of cands.sort((a, b) => b.count - a.count)) for (const l of c.lemmas) if (topSet.has(l)) seen.set(l, [...(seen.get(l) ?? []), c.form]);
  const covered = cands.filter((c) => c.lemmas.length).reduce((a, c) => a + c.count, 0) / cands.reduce((a, c) => a + c.count, 0);
  console.log(`${course}: ${freq.size} frequency forms, ${(covered * 100).toFixed(1)}% of tokens matched to a lemma; kept top ${top.length}`);

  // Pass 2: details for the kept lemmas.
  const details = new Map<string, { glosses: string[]; stressed: string | null; ipa: string | null; forms: Draft["forms"] }>();
  for await (const line of lines(kaikki)) {
    if (!line.includes(`"lang_code": "${course}"`)) continue;
    const e = JSON.parse(line) as KEntry;
    const pos = mapPos(e.pos);
    if (e.lang_code !== course || !pos) continue;
    const lk = `${lemmaWord(course, e.word)}|${pos}`;
    if (!topSet.has(lk) || !sensesOf(e, lk).length) continue;
    const d = details.get(lk) ?? { glosses: [], stressed: null, ipa: null, forms: null };
    // The canonical form sometimes carries extras ("с (s)"); it must spell the lemma.
    const written = lang.stress ? tools.written((canonical(e) ?? e.word).split(" (")[0]) : null;
    const stressed = written === null ? null : plain(written) === lemmaWord(course, e.word) ? written : tools.written(e.word);
    const glosses = usableSenses(e).length ? glossesOf(e) : sensesOf(e, lk).map((s) => s.glosses!.at(-1)!);
    // Homographs with different stress (за́мок / замо́к) get their stress in front of their senses.
    const tag = d.stressed && stressed !== d.stressed ? `(${stressed}) ` : "";
    d.glosses.push(...glosses.map((g) => tag + g));
    d.stressed ??= stressed;
    d.ipa ??= ipaOf(e);
    // `popularity` ranks candidate words (used to choose among several Russian aspect partners).
    d.forms ??= pos === "noun" || pos === "verb" || pos === "adj" ? tools.convertForms(pos, e, (w) => score.get(`${lemmaWord(course, w)}|verb`) ?? 0) : { kind: "none" };
    details.set(lk, d);
  }

  // Tatoeba sentences that have an English translation.
  const tat = path.join(sourcesDir(), "tatoeba");
  const code = lang.tatoeba;
  const toEng = new Map<number, number>();
  for await (const line of lines(path.join(tat, `${code}-eng_links.tsv`))) {
    const [a, b] = line.split("\t").map(Number);
    if (!toEng.has(a)) toEng.set(a, b);
  }
  const lemmaSentences = new Map<string, { id: number; text: string; words: number }[]>();
  const allPairs: { id: number; text: string }[] = []; // for sentences.tsv: lesson writers search them by grammar pattern
  for await (const line of lines(path.join(tat, `${code}_sentences.tsv`))) {
    const [id, , text] = line.split("\t");
    if (!toEng.has(Number(id))) continue;
    const words = wordsOf(text);
    if (words.length >= 2 && words.length <= 25) allPairs.push({ id: Number(id), text });
    if (words.length < 3 || words.length > 14) continue;
    const hit = new Set(words.flatMap((w) => [...(formmap.get(key(course, w)) ?? [])].filter((l) => topSet.has(l))));
    for (const l of hit) {
      const list = lemmaSentences.get(l) ?? [];
      if (list.length < 300) list.push({ id: Number(id), text, words: words.length });
      lemmaSentences.set(l, list);
    }
  }
  const engNeeded = new Set<number>();
  const picked = new Map<string, { id: number; text: string }[]>();
  for (const [l, list] of lemmaSentences) {
    const unique = [...new Map(list.map((s) => [s.text.toLowerCase(), s])).values()].sort((a, b) => a.words - b.words);
    const n = Math.min(CANDIDATES, unique.length);
    const choice = Array.from({ length: n }, (_, i) => unique[Math.floor(((i + 0.5) * unique.length) / n)]);
    picked.set(l, choice);
    for (const s of choice) engNeeded.add(toEng.get(s.id)!);
  }
  for (const s of allPairs) engNeeded.add(toEng.get(s.id)!);
  const eng = new Map<number, string>();
  for await (const line of lines(path.join(tat, "eng_sentences.tsv"))) {
    const [id, , text] = line.split("\t");
    if (engNeeded.has(Number(id))) eng.set(Number(id), text);
  }

  const drafts: Draft[] = [...topSet.keys()].filter((lk) => details.has(lk)).map((lk) => {
    const [lemma, pos] = lk.split("|") as [string, Pos];
    const d = details.get(lk)!;
    return {
      id: wordId(course, lemma, pos),
      ...topSet.get(lk)!,
      lemma,
      pos,
      stressed: d.stressed,
      ipa: d.ipa,
      glosses: d.glosses.slice(0, 8),
      forms: d.forms,
      seen: (seen.get(lk) ?? []).slice(0, 6),
      candidates: (picked.get(lk) ?? []).map((s) => ({ id: s.id, text: s.text, en: eng.get(toEng.get(s.id)!) ?? "" })).filter((s) => s.en),
    };
  });

  const dir = buildDir(course);
  writeJson(path.join(dir, "lexicon.json"), { builtAt: new Date().toISOString(), formsRead: freq.size, lemmas: drafts });
  fs.writeFileSync(path.join(dir, "dict.tsv"), [...dict].map(([k, v]) => `${k}\t${[...v].join("|")}`).join("\n") + "\n");
  // Which kept lemmas a written form can belong to, and every Tatoeba sentence with its English translation:
  // the grammar step uses them to find example sentences made of words the learner knows.
  const lemmaLines = [...formmap].map(([form, ls]) => [form, [...ls].filter((l) => topSet.has(l))] as const).filter(([, ls]) => ls.length);
  fs.writeFileSync(path.join(dir, "lemmas.tsv"), lemmaLines.map(([form, ls]) => `${form}\t${ls.join(";")}`).join("\n") + "\n");
  const pairs = allPairs.filter((s) => eng.has(toEng.get(s.id)!)).map((s) => `${s.id}\t${s.text.replaceAll("\t", " ")}\t${eng.get(toEng.get(s.id)!)!.replaceAll("\t", " ")}`);
  fs.writeFileSync(path.join(dir, "sentences.tsv"), pairs.join("\n") + "\n");
  const pct = (f: (d: Draft) => boolean) => `${((drafts.filter(f).length / drafts.length) * 100).toFixed(0)}%`;
  const inflecting = (d: Draft) => d.pos === "noun" || d.pos === "verb" || d.pos === "adj";
  console.log(
    `${course}: ${drafts.length} drafts in ${((Date.now() - t0) / 1000).toFixed(0)} s. Inflection table ${pct((d) => !inflecting(d) || !!d.forms)}, IPA ${pct((d) => !!d.ipa)}, ` +
      `3+ Tatoeba candidates ${pct((d) => d.candidates.length >= 3)} → ${path.relative(process.cwd(), dir)}/`,
  );
}

for (const course of coursesFromArgs(rest)) await build(course);
