// Downloads the open data the courses are built from (about 2 GB unpacked):
// - word frequency lists (hermitdave/FrequencyWords, OpenSubtitles 2018, CC BY-SA 4.0)
// - English Wiktionary extracts per language (kaikki.org / wiktextract, CC BY-SA 4.0)
// - Tatoeba sentences and their links to English translations (CC BY 2.0 FR)
//
// Usage: npm run fetch:sources [ru|ro ...] [--force]

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { LANGUAGES } from "../content/languages/index.ts";
import { coursesFromArgs, parseArgs, sourcesDir } from "./lib.ts";

const { flags, rest } = parseArgs();
const TATOEBA = "https://downloads.tatoeba.org/exports/per_language";

async function download(url: string, file: string) {
  const target = file.replace(/\.bz2$/, "");
  if (fs.existsSync(target) && flags.force !== "true") return console.log(`  have ${path.relative(process.cwd(), target)}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body as never), fs.createWriteStream(file));
  if (file.endsWith(".bz2")) execFileSync("bunzip2", ["-f", file]);
  console.log(`  got  ${path.relative(process.cwd(), target)}`);
}

const dir = sourcesDir();
await download(`${TATOEBA}/eng/eng_sentences.tsv.bz2`, path.join(dir, "tatoeba", "eng_sentences.tsv.bz2"));
for (const course of coursesFromArgs(rest)) {
  const c = LANGUAGES[course];
  console.log(`${course}:`);
  await download(c.frequencyUrl, path.join(dir, `${course}_50k.txt`));
  await download(c.wiktionaryUrl, path.join(dir, "kaikki", `${course}.jsonl`));
  await download(`${TATOEBA}/${c.tatoeba}/${c.tatoeba}_sentences.tsv.bz2`, path.join(dir, "tatoeba", `${c.tatoeba}_sentences.tsv.bz2`));
  await download(`${TATOEBA}/${c.tatoeba}/${c.tatoeba}-eng_links.tsv.bz2`, path.join(dir, "tatoeba", `${c.tatoeba}-eng_links.tsv.bz2`));
}
