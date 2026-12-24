// Piper voices running on the device (ONNX Runtime in WebAssembly), for the voice test page. The model of a voice is
// downloaded once (about 63 MB) and kept in the browser's private file storage. The result plays through an <audio>
// element: media audio, which follows the media volume and is not muted by the silent switch.

import { remove, stored, TtsSession } from "@mintplex-labs/piper-tts-web";
import type { CourseId } from "./content.ts";

export type PiperVoice = { id: string; name: string; gender: "female" | "male" };

export const PIPER_VOICES: Record<CourseId, PiperVoice[]> = {
  ru: [
    { id: "ru_RU-irina-medium", name: "Irina", gender: "female" },
    { id: "ru_RU-dmitri-medium", name: "Dmitri", gender: "male" },
    { id: "ru_RU-denis-medium", name: "Denis", gender: "male" },
    { id: "ru_RU-ruslan-medium", name: "Ruslan", gender: "male" },
  ],
  ro: [{ id: "ro_RO-mihai-medium", name: "Mihai", gender: "male" }],
  tr: [
    { id: "tr_TR-dfki-medium", name: "dfki", gender: "male" },
    { id: "tr_TR-fahrettin-medium", name: "Fahrettin", gender: "male" },
    { id: "tr_TR-fettah-medium", name: "Fettah", gender: "male" },
  ],
};

export const storedVoices = (): Promise<string[]> => stored() as Promise<string[]>;
export const removeVoice = (id: string) => remove(id as never);

// The library keeps one session and does not reload the model when the voice changes: start a fresh one per voice.
let session: TtsSession | null = null;
let sessionVoice = "";
export async function loadVoice(id: string, progress?: (loaded: number, total: number) => void): Promise<void> {
  if (session && sessionVoice === id) return;
  TtsSession._instance = null;
  session = null;
  const s = await TtsSession.create({ voiceId: id as never, progress: (p) => progress?.(p.loaded, p.total) });
  session = s;
  sessionVoice = id;
}

/** Speech for a text with the loaded voice, as a WAV file. */
export async function synthesize(text: string): Promise<Blob> {
  if (!session) throw new Error("No voice loaded");
  return session.predict(text);
}

// ---------- playback ----------

let audio: HTMLAudioElement | null = null;
let unlocked = false;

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
 * Call at the start of a tap, before anything async: iOS lets an audio element play later without a tap only once
 * it has played during one.
 */
export function unlockAudio() {
  audio ??= new Audio();
  if (unlocked) return;
  unlocked = true;
  audio.src = URL.createObjectURL(silence());
  void audio.play().catch(() => (unlocked = false));
}

/** Plays a WAV blob; resolves when it ends. */
export function play(wav: Blob): Promise<void> {
  audio ??= new Audio();
  const a = audio;
  if (a.src.startsWith("blob:")) URL.revokeObjectURL(a.src);
  a.src = URL.createObjectURL(wav);
  return new Promise((resolve, reject) => {
    a.onended = () => resolve();
    a.onerror = () => reject(new Error("Playback failed"));
    a.play().catch(reject);
  });
}

export function stopAudio() {
  audio?.pause();
}

/** Length of a 16-bit mono WAV in seconds. */
export async function wavSeconds(wav: Blob): Promise<number> {
  const head = new DataView(await wav.slice(0, 44).arrayBuffer());
  return (wav.size - 44) / head.getUint32(28, true);
}
