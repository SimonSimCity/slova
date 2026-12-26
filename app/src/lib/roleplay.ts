// Role-play scenes with the tutor. The cast (name, gender) is fixed here, before the first line: the model gets it with
// every request, each line names its speaker, and lines that break it are asked for again. Opening lines are written
// here too, so a scene starts at once and without using up a request.

import { LANGUAGES } from "../../../content/languages/index.ts";
import { db } from "./db.ts";
import { textGender, type Gender } from "./gender.ts";
import type { CourseId, Level } from "./content.ts";
import { fold, words } from "./text.ts";
import { chat, type Message, type ModelId } from "./tutor.ts";

export type Character = { id: string; name: string; gender: Gender; role: string };
export type Line = { who: string; text: string; en: string };
export type Turn = { by: "learner"; text: string; fix?: string | null; why?: string | null } | { by: "cast"; lines: Line[] };
export type Scene = { id: string; title: string; goal: string; formal: boolean; cast: Character[]; opening: Line[] };

type Opening = Record<CourseId, [text: string, en: string][]>;
type Draft = { id: string; title: string; goal: string; formal: boolean; /** Gender of a single character in courses with a woman's and a man's voice. */ cast: { gender: Gender; role: string }[]; opening: Opening };

const NAMES: Record<CourseId, Record<Gender, { formal: string; informal: string }>> = {
  ru: { f: { formal: "Анна", informal: "Анна" }, m: { formal: "Дмитрий", informal: "Дима" } },
  ro: { f: { formal: "Ana", informal: "Ana" }, m: { formal: "Mihai", informal: "Mihai" } },
  tr: { f: { formal: "Ayşe", informal: "Ayşe" }, m: { formal: "Mehmet", informal: "Mehmet" } },
};

const DRAFTS: Draft[] = [
  {
    id: "cafe",
    title: "At the café",
    goal: "Order something to eat and drink, then pay.",
    formal: true,
    cast: [{ gender: "f", role: "serves the guests in a café" }],
    opening: { ru: [["Здра́вствуйте! Что вы хоти́те?", "Hello! What would you like?"]], ro: [["Bună ziua! Ce doriți?", "Hello! What would you like?"]], tr: [["Hoş geldiniz! Ne istersiniz?", "Welcome! What would you like?"]] },
  },
  {
    id: "market",
    title: "At the market",
    goal: "Buy fruit and vegetables and ask about prices.",
    formal: true,
    cast: [{ gender: "m", role: "sells fruit and vegetables at a market" }],
    opening: { ru: [["До́брый день! Что вы хоти́те купи́ть?", "Good afternoon! What would you like to buy?"]], ro: [["Bună ziua! Ce doriți să cumpărați?", "Hello! What would you like to buy?"]], tr: [["Merhaba! Ne almak istiyorsunuz?", "Hello! What would you like to buy?"]] },
  },
  {
    id: "neighbour",
    title: "A new neighbour",
    goal: "Introduce yourself and get to know each other.",
    formal: true,
    cast: [{ gender: "f", role: "lives next door and meets the learner for the first time" }],
    opening: { ru: [["Здра́вствуйте! Я ва́ша но́вая сосе́дка, А́нна. Как вас зову́т?", "Hello! I'm your new neighbour, Anna. What's your name?"]], ro: [["Bună ziua! Sunt noul dumneavoastră vecin, Mihai. Cum vă numiți?", "Hello! I'm your new neighbour, Mihai. What's your name?"]], tr: [["Merhaba! Ben yeni komşunuz Mehmet. Adınız ne?", "Hello! I'm your new neighbour, Mehmet. What's your name?"]] },
  },
  {
    id: "doctor",
    title: "At the doctor's",
    goal: "Say what hurts and since when.",
    formal: true,
    cast: [{ gender: "m", role: "is a doctor and asks simple questions about how the learner feels" }],
    opening: { ru: [["Здра́вствуйте! Что у вас боли́т?", "Hello! What hurts?"]], ro: [["Bună ziua! Ce vă doare?", "Hello! What hurts?"]], tr: [["Merhaba! Neyiniz var?", "Hello! What's the matter?"]] },
  },
  {
    id: "weekend",
    title: "Plans with two friends",
    goal: "Agree on what to do at the weekend.",
    formal: false,
    cast: [
      { gender: "f", role: "a friend who likes being outside" },
      { gender: "m", role: "a friend who likes films and food" },
    ],
    opening: {
      ru: [["Приве́т! Что мы де́лаем в суббо́ту?", "Hi! What are we doing on Saturday?"], ["Я хочу́ пойти́ в кино́. А ты?", "I want to go to the cinema. And you?"]],
      ro: [["Bună! Ce facem sâmbătă?", "Hi! What are we doing on Saturday?"], ["Eu vreau să merg la film. Tu ce vrei să faci?", "I want to go to the cinema. What do you want to do?"]],
      tr: [["Merhaba! Cumartesi ne yapıyoruz?", "Hi! What are we doing on Saturday?"], ["Ben sinemaya gitmek istiyorum. Sen ne yapmak istiyorsun?", "I want to go to the cinema. What do you want to do?"]],
    },
  },
];

/** The scenes of a course. Romanian and Turkish have only men's natural voices: a single character is a man there. */
export function scenesFor(course: CourseId): Scene[] {
  return DRAFTS.map(({ id, title, goal, formal, cast, opening }) => {
    const people = cast.map((c): Character => {
      const gender = cast.length === 1 && course !== "ru" ? "m" : c.gender;
      return { id: gender === "f" ? "woman" : "man", name: NAMES[course][gender][formal ? "formal" : "informal"], gender, role: c.role };
    });
    return { id, title, goal, formal, cast: people, opening: opening[course].map(([text, en], i) => ({ who: people[i].id, text, en })) };
  });
}

// ---------- Saved conversations (one per course and scene, on this device) ----------

const chatKey = (course: CourseId, scene: string) => `tutor-chat:${course}:${scene}`;
export const loadTurns = async (course: CourseId, scene: Scene): Promise<Turn[]> => ((await db.kv.get(chatKey(course, scene.id)))?.value as Turn[] | undefined) ?? [{ by: "cast", lines: scene.opening }];
export const saveTurns = (course: CourseId, scene: Scene, turns: Turn[]) => db.kv.put({ key: chatKey(course, scene.id), value: turns });
export const deleteTurns = (course: CourseId, scene: Scene) => db.kv.delete(chatKey(course, scene.id));

// ---------- The model's part ----------

const SPELLING: Record<CourseId, string> = {
  ru: "Mark the stressed vowel of every word with more than one syllable with an acute accent (приве́т).",
  ro: "Use correct diacritics (ă â î ș ț).",
  tr: "Use correct Turkish letters (ç ğ ı ö ş ü).",
};

function instructions(course: CourseId, level: Level, scene: Scene, learner: Gender): string {
  const lang = LANGUAGES[course].name;
  const person = (g: Gender) => (g === "f" ? "woman" : "man");
  return `You run a spoken role-play for an English speaker learning ${lang} at level ${level}.
Scene: ${scene.title}. The learner's goal: ${scene.goal}
Cast (fixed; never add, rename or swap characters):
${scene.cast.map((c) => `- ${c.id}: ${c.name}, a ${person(c.gender)}, ${c.role}`).join("\n")}
- learner: a ${person(learner)}. Never write lines for the learner.
Rules:
- Speak only ${lang} in "text": short everyday sentences for level ${level}, one or two per line, ${scene.cast.length > 1 ? "at most two lines" : "one line"} per turn. React to what the learner said and end with something they can answer.
- Each character's grammar must match their gender. Address the learner as a ${person(learner)}, ${scene.formal ? "formally" : "informally"}.
- ${SPELLING[course]}
- Check the learner's last message for mistakes in grammar, spelling or word choice. If there is a real mistake, "fix" is their whole message corrected with minimal changes and "why" is one short English explanation. If they wrote in English, "fix" is how to say it in ${lang}. If it is correct ${lang}, both are null. Ignore punctuation, capital letters and stress marks.
Answer with one JSON object and nothing else:
{"fix": string|null, "why": string|null, "lines": [{"who": "character id", "text": "${lang}", "en": "English translation"}]}`;
}

type Answer = { fix: string | null; why: string | null; lines: Line[] };

/** The answer, or null when it is not usable: no JSON, an unknown speaker, or grammar of the other gender. */
async function read(course: CourseId, scene: Scene, said: string, raw: string): Promise<Answer | null> {
  let data: Partial<Answer>;
  try {
    data = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as Partial<Answer>;
  } catch {
    return null;
  }
  if (!Array.isArray(data.lines) || !data.lines.length) return null;
  const lines: Line[] = [];
  for (const l of data.lines) {
    const c = scene.cast.find((x) => x.id === l?.who);
    if (!c || typeof l.text !== "string" || !l.text.trim()) return null;
    const heard = await textGender(course, [l.text]);
    if (heard && heard !== c.gender) return null;
    lines.push({ who: c.id, text: l.text.trim(), en: typeof l.en === "string" ? l.en : "" });
  }
  const plain = (s: string) => words(fold(course, s)).join(" ");
  const fix = typeof data.fix === "string" && data.fix.trim() && plain(data.fix) !== plain(said) ? data.fix.trim() : null;
  return { fix, why: fix && typeof data.why === "string" ? data.why : null, lines };
}

/** Sends the conversation, whose last turn is the learner's, and returns it with the correction and the cast's reply. */
export async function reply(course: CourseId, level: Level, scene: Scene, learner: Gender, model: ModelId, turns: Turn[], signal: AbortSignal): Promise<Turn[]> {
  const last = turns[turns.length - 1];
  if (last?.by !== "learner") return turns;
  const messages: Message[] = [
    { role: "system", content: instructions(course, level, scene, learner) },
    // Enough to remember the scene; older turns only make requests larger.
    ...turns.slice(-24).map((t): Message => (t.by === "learner" ? { role: "user", content: t.text } : { role: "assistant", content: JSON.stringify({ fix: null, why: null, lines: t.lines }) })),
  ];
  for (let i = 0; i < 2; i++) {
    const a = await read(course, scene, last.text, (await chat(model, messages, signal)).text);
    if (a) return [...turns.slice(0, -1), { ...last, fix: a.fix, why: a.why }, { by: "cast", lines: a.lines }];
  }
  throw new Error("The model's answer was not usable. Try again.");
}
