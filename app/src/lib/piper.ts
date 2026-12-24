// Natural voices: Piper running on the device (ONNX Runtime in WebAssembly). A voice is downloaded once (about 63 MB)
// into the browser's private file storage; the runtime files are cached by the service worker, so it then works
// offline. Clips play through an <audio> element: media audio, which follows the media volume and is not muted by
// the silent switch (unlike the Web Speech voices on iOS).
//
// Text becomes phonemes first. The phonemizer that runs in the browser (an older espeak-ng) ignores stress marks, so
// Russian course text comes with phonemes made by tools/phonemes.py (data/ru-phonemes.json); other text uses it.

import { useSyncExternalStore } from "react";
import type { InferenceSession, Tensor } from "onnxruntime-web/wasm";
import type { CourseId } from "./content.ts";
import { getSettings } from "./settings.ts";

export type PiperVoice = { id: string; name: string; gender: "female" | "male" };

export const PIPER_VOICES: Record<CourseId, PiperVoice[]> = {
  ru: [
    { id: "ru_RU-irina-medium", name: "Irina", gender: "female" },
    { id: "ru_RU-ruslan-medium", name: "Ruslan", gender: "male" },
    { id: "ru_RU-dmitri-medium", name: "Dmitri", gender: "male" },
    { id: "ru_RU-denis-medium", name: "Denis", gender: "male" },
  ],
  ro: [{ id: "ro_RO-mihai-medium", name: "Mihai", gender: "male" }],
  tr: [
    { id: "tr_TR-dfki-medium", name: "dfki", gender: "male" },
    { id: "tr_TR-fahrettin-medium", name: "Fahrettin", gender: "male" },
    { id: "tr_TR-fettah-medium", name: "Fettah", gender: "male" },
  ],
};

/** About the download size of one voice, in MB. */
export const VOICE_MB = 63;

/** The voices a course uses: Russian a woman's and a man's (the grammar of a sentence can need either). */
export function courseVoices(course: CourseId): { f?: string; m: string } {
  if (course === "ru") return { f: "ru_RU-irina-medium", m: "ru_RU-ruslan-medium" };
  const chosen = getSettings().naturalVoices[course];
  const list = PIPER_VOICES[course];
  return { m: list.find((v) => v.id === chosen)?.id ?? list[0].id };
}
const required = (course: CourseId) => Object.values(courseVoices(course)).filter((v): v is string => !!v);

// ---------- the voice files ----------

// Voices live in the folder "piper" of the private file storage: <id>.onnx (the model) and <id>.onnx.json (settings).
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("piper", { create: true });

async function storedIds(): Promise<string[]> {
  const names = new Set<string>();
  for await (const name of (await folder()).keys()) names.add(name);
  return [...names].filter((n) => n.endsWith(".onnx") && names.has(n + ".json")).map((n) => n.slice(0, -5));
}

let have = new Set<string>();
let downloading: Partial<Record<CourseId, number>> = {};
let version = 0;
const listeners = new Set<() => void>();
const changed = () => {
  version++;
  listeners.forEach((l) => l());
};
export const refreshStored = () =>
  storedIds()
    .then((ids) => {
      have = new Set(ids);
      changed();
    })
    .catch(() => {});
if (typeof navigator !== "undefined" && navigator.storage && "getDirectory" in navigator.storage) void refreshStored();

export const naturalReady = (course: CourseId) => required(course).every((v) => have.has(v));
export const hasVoice = (id: string) => have.has(id);

export type NaturalStatus = { state: "ready" | "missing" | "downloading"; progress: number };
/** Whether a course's natural voices are downloaded (re-renders on change). */
export function useNatural(course: CourseId): NaturalStatus {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  if (downloading[course] !== undefined) return { state: "downloading", progress: downloading[course]! };
  return { state: naturalReady(course) ? "ready" : "missing", progress: 1 };
}

const HF = "https://huggingface.co/diffusionstudio/piper-voices/resolve/main";
/** ru_RU-irina-medium → …/ru/ru_RU/irina/medium/ru_RU-irina-medium.onnx */
function modelUrl(id: string) {
  const [locale, ...rest] = id.split("-");
  const quality = rest.pop()!;
  return `${HF}/${locale.split("_")[0]}/${locale}/${rest.join("-")}/${quality}/${id}.onnx`;
}

/** Fetches a file into the voice folder, checking its size. */
async function fetchToStorage(url: string, progress?: (loaded: number, total: number) => void) {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const total = +(res.headers.get("Content-Length") ?? 0);
  const dir = await folder();
  const name = url.split("/").at(-1)!;
  const file = await dir.getFileHandle(name, { create: true });
  const out = await file.createWritable();
  const reader = res.body.getReader();
  let loaded = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      await out.write(value);
      loaded += value.length;
      progress?.(loaded, total);
    }
    await out.close();
  } catch (e) {
    await out.abort().catch(() => {});
    await dir.removeEntry(name).catch(() => {});
    throw e;
  }
  if (total && (await file.getFile()).size !== total) {
    await dir.removeEntry(name).catch(() => {});
    throw new Error("Download incomplete");
  }
}

/** Downloads one voice (settings first: a voice counts as present once both files are there). */
export async function downloadVoice(id: string, progress?: (share: number) => void) {
  const url = modelUrl(id);
  await fetchToStorage(url + ".json");
  await fetchToStorage(url, (loaded, total) => total && progress?.(loaded / total));
  await refreshStored();
}

/** Downloads the course's voices, then makes one clip with each so the runtime files are fetched (and cached) too. */
export async function downloadNatural(course: CourseId): Promise<void> {
  const ids = required(course).filter((v) => !have.has(v));
  void navigator.storage?.persist?.();
  downloading = { ...downloading, [course]: 0 };
  changed();
  try {
    for (let i = 0; i < ids.length; i++)
      await downloadVoice(ids[i], (share) => {
        downloading = { ...downloading, [course]: (i + share) / ids.length };
        changed();
      });
    for (const id of required(course)) await clip(course, id, "а");
  } finally {
    const { [course]: _, ...rest } = downloading;
    downloading = rest;
    changed();
  }
}

export async function removeVoice(id: string) {
  const s = sessions.get(id);
  sessions.delete(id);
  await s?.session.release().catch(() => {});
  const dir = await folder();
  for (const name of [id + ".onnx", id + ".onnx.json"]) await dir.removeEntry(name).catch(() => {});
  await refreshStored();
}
export async function removeNatural(course: CourseId) {
  for (const id of required(course)) await removeVoice(id);
}

// ---------- making clips ----------

const ORT_WASM = "https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/";
const PHONEMIZER = "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize";

type Ort = typeof import("onnxruntime-web/wasm");
let ortModule: Promise<Ort> | null = null;
const ort = () =>
  (ortModule ??= import("onnxruntime-web/wasm").then((m) => {
    const o = ((m as { default?: Ort }).default ?? m) as Ort;
    o.env.wasm.wasmPaths = ORT_WASM;
    // Several threads need cross-origin isolation, which GitHub Pages cannot turn on.
    o.env.wasm.numThreads = 1;
    return o;
  }));

type VoiceConfig = {
  audio: { sample_rate: number };
  espeak: { voice: string };
  inference: { noise_scale: number; length_scale: number; noise_w: number };
  phoneme_id_map: Record<string, number[]>;
  num_speakers?: number;
};
type Voice = { config: VoiceConfig; session: InferenceSession };

// At most two voices in memory (Russian uses two); the one used longest ago is freed.
const sessions = new Map<string, Voice>();
async function voice(id: string): Promise<Voice> {
  const hit = sessions.get(id);
  if (hit) {
    sessions.delete(id);
    sessions.set(id, hit);
    return hit;
  }
  const o = await ort();
  const dir = await folder();
  const file = async (name: string) => (await dir.getFileHandle(name)).getFile();
  const config = JSON.parse(await (await file(id + ".onnx.json")).text()) as VoiceConfig;
  const session = await o.InferenceSession.create(new Uint8Array(await (await file(id + ".onnx")).arrayBuffer()), { executionProviders: ["wasm"] });
  sessions.set(id, { config, session });
  while (sessions.size > 2) {
    const [old, v] = sessions.entries().next().value!;
    sessions.delete(old);
    await v.session.release().catch(() => {});
  }
  return sessions.get(id)!;
}

// One clip at a time: the model runs one at a time anyway, and loading a voice must not happen twice.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>): Promise<T> => {
  const p = queue.then(f, f);
  queue = p.catch(() => {});
  return p;
};

/** Loads a voice into memory (the test page shows how long that takes). */
export const loadVoice = (id: string) => serial(() => voice(id)).then(() => {});

// Phonemes made with the course's stress (tools/phonemes.py): text → one phoneme string per sentence.
const phonemeFiles = new Map<CourseId, Promise<Record<string, string[]>>>();
function coursePhonemes(course: CourseId) {
  let p = phonemeFiles.get(course);
  if (!p) {
    p = fetch(`data/${course}-phonemes.json`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
    phonemeFiles.set(course, p);
  }
  return p;
}

/** Phoneme ids of a phoneme string, as Piper builds them: start, then each phoneme followed by padding, end. */
function toIds(phonemes: string, map: Record<string, number[]>): number[] {
  const ids = [...map["^"], ...map["_"]];
  for (const ph of phonemes) if (map[ph]) ids.push(...map[ph], ...map["_"]);
  ids.push(...map["$"]);
  return ids;
}

/** Phoneme ids from the browser's phonemizer (espeak-ng in WebAssembly). */
async function phonemize(text: string, lang: string): Promise<number[]> {
  // @ts-expect-error The library's phonemizer chunk, aliased in vite.config.ts; it has no types.
  const { createPiperPhonemize } = await import("piper-phonemize");
  return new Promise((resolve, reject) => {
    createPiperPhonemize({
      print: (line: string) => resolve(JSON.parse(line).phoneme_ids),
      printErr: () => {},
      locateFile: (url: string) => (url.endsWith(".wasm") ? PHONEMIZER + ".wasm" : url.endsWith(".data") ? PHONEMIZER + ".data" : url),
    })
      .then((m: { callMain(args: string[]): void }) => m.callMain(["-l", lang, "--input", JSON.stringify([{ text }]), "--espeak_data", "/espeak-ng-data"]))
      .catch(reject);
  });
}

async function synthesize(course: CourseId, id: string, text: string): Promise<Blob> {
  const v = await voice(id);
  const o = await ort();
  const known = (await coursePhonemes(course))[text];
  const parts = known ? known.map((p) => toIds(p, v.config.phoneme_id_map)) : [await phonemize(text, v.config.espeak.voice)];
  const { noise_scale, length_scale, noise_w } = v.config.inference;
  const rate = v.config.audio.sample_rate;
  const pcm: Float32Array[] = [];
  for (const ids of parts) {
    const feeds: Record<string, Tensor> = {
      input: new o.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
      input_lengths: new o.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]),
      scales: new o.Tensor("float32", Float32Array.from([noise_scale, length_scale, noise_w]), [3]),
    };
    if ((v.config.num_speakers ?? 1) > 1) feeds.sid = new o.Tensor("int64", BigInt64Array.from([0n]), [1]);
    const out = await v.session.run(feeds);
    if (pcm.length) pcm.push(new Float32Array(Math.round(rate * 0.25))); // a pause between sentences
    pcm.push(out.output.data as Float32Array);
  }
  return wav(pcm, rate);
}

/** 16-bit mono WAV of PCM chunks. */
function wav(chunks: Float32Array[], rate: number): Blob {
  const n = chunks.reduce((a, c) => a + c.length, 0);
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, n * 2, true);
  let p = 44;
  for (const c of chunks)
    for (const x of c) {
      v.setInt16(p, Math.max(-1, Math.min(1, x)) * 0x7fff, true);
      p += 2;
    }
  return new Blob([v.buffer], { type: "audio/wav" });
}

const clips = new Map<string, Promise<Blob>>();
/** Speech for a text as a WAV file; the last 150 are kept. */
export function clip(course: CourseId, id: string, text: string): Promise<Blob> {
  const key = id + "\u0000" + text;
  let p = clips.get(key);
  if (p) {
    clips.delete(key);
    clips.set(key, p);
    return p;
  }
  p = serial(() => synthesize(course, id, text));
  p.catch(() => clips.delete(key));
  clips.set(key, p);
  if (clips.size > 150) clips.delete(clips.keys().next().value!);
  return p;
}

// ---------- playback ----------

let audio: HTMLAudioElement | null = null;
let unlocked = false;
let ended: (() => void) | null = null;

/** A few milliseconds of silence as a WAV file. */
function silence(): Blob {
  const n = 800;
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, n * 2, true);
  return new Blob([v.buffer], { type: "audio/wav" });
}

/**
 * iOS lets an audio element play without a tap only once it has played during one: the first tap anywhere plays a
 * moment of silence on it.
 */
export function unlockAudio() {
  audio ??= new Audio();
  if (unlocked) return;
  unlocked = true;
  audio.src = URL.createObjectURL(silence());
  void audio.play().catch(() => (unlocked = false));
}
if (typeof document !== "undefined") {
  const first = () => {
    unlockAudio();
    if (unlocked) for (const t of ["touchend", "click", "keydown"]) document.removeEventListener(t, first, true);
  };
  for (const t of ["touchend", "click", "keydown"]) document.addEventListener(t, first, true);
}

/** Plays a WAV clip at a rate (pitch kept); resolves when it ends or is stopped. */
export function play(wav: Blob, rate = 1): Promise<void> {
  audio ??= new Audio();
  const a = audio;
  stopAudio();
  if (a.src.startsWith("blob:")) URL.revokeObjectURL(a.src);
  a.src = URL.createObjectURL(wav);
  a.playbackRate = rate;
  a.preservesPitch = true;
  return new Promise((resolve, reject) => {
    ended = resolve;
    a.onended = () => {
      ended = null;
      resolve();
    };
    a.onerror = () => reject(new Error("Playback failed"));
    a.play().catch(reject);
  });
}

export function stopAudio() {
  audio?.pause();
  const e = ended;
  ended = null;
  e?.();
}

/** Length of a 16-bit mono WAV in seconds. */
export async function wavSeconds(wav: Blob): Promise<number> {
  const head = new DataView(await wav.slice(0, 44).arrayBuffer());
  return (wav.size - 44) / head.getUint32(28, true);
}
