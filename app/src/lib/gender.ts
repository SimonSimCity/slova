// Whether a Russian sentence is said by a woman or a man: the past tense and short adjectives agree with "я"
// (я была́ / я был, я ра́да / я рад). Used to pick a female or male voice. Other languages: always null.

import { loadCourse, type Course, type CourseId } from "./content.ts";

export type Gender = "f" | "m";

const norm = (s: string) => s.normalize("NFD").replace(/[̀́]/g, "").normalize("NFC").toLowerCase().replaceAll("ё", "е");

// Words outside the course's tables that show the speaker's gender.
const FIXED: Record<Gender, string[]> = {
  f: ["сама", "одна", "рада", "должна", "готова", "согласна", "замужем", "уверена", "занята", "больна", "довольна", "счастлива"],
  m: ["сам", "один", "рад", "должен", "готов", "согласен", "женат", "уверен", "занят", "болен", "доволен", "счастлив"],
};

type Sets = Record<Gender, Set<string>>;
const sets = new Map<CourseId, Promise<Sets | null>>();

function build(course: Course): Sets {
  const out: Sets = { f: new Set(FIXED.f), m: new Set(FIXED.m) };
  for (const w of course.words) {
    const f = w.forms;
    if (f.kind === "ru-verb") {
      out.f.add(norm(f.past.f));
      out.m.add(norm(f.past.m));
    } else if (f.kind === "ru-adj" && f.short) {
      out.f.add(norm(f.short.f));
      out.m.add(norm(f.short.m));
    }
  }
  // A form that is both (none expected) says nothing.
  for (const x of out.f) if (out.m.has(x)) (out.f.delete(x), out.m.delete(x));
  return out;
}

function formsOf(course: CourseId): Promise<Sets | null> {
  if (course !== "ru") return Promise.resolve(null);
  let p = sets.get(course);
  if (!p) sets.set(course, (p = loadCourse(course).then(build)));
  return p;
}

/** The gender the sentences show for the speaker (a clause with я and a gendered form), or null. */
export async function textGender(course: CourseId, texts: string[]): Promise<Gender | null> {
  const s = await formsOf(course);
  if (!s) return null;
  let f = 0;
  let m = 0;
  for (const t of texts)
    for (const clause of norm(t).split(/[,.;:!?—–()«»"…]+|\s(?:и|а|но|или|что|когда|потому|если)\s/)) {
      const words = clause.split(/[^\p{L}-]+/u).filter(Boolean);
      if (!words.includes("я")) continue;
      for (const w of words) {
        if (s.f.has(w)) f++;
        if (s.m.has(w)) m++;
      }
    }
  return f > m ? "f" : m > f ? "m" : null;
}

// Speaker names and roles in the texts.
const MALE_IN_A = new Set(["дима", "миша", "саша", "ваня", "коля", "петя", "паша", "лёша", "леша", "серёжа", "сережа", "юра", "вова", "толя", "федя", "гоша", "никита", "илья", "кузьма", "мужчина", "папа", "дедушка", "дядя"]);
const FEMALE = new Set(["мама", "бабушка", "тётя", "тетя", "женщина", "девушка", "девочка", "продавщица", "сотрудница", "официантка", "студентка", "учительница", "медсестра", "секретарша", "соседка", "подруга"]);

function nameGender(name: string): Gender | null {
  const first = norm(name).split(/\s+/)[0];
  if (FEMALE.has(first)) return "f";
  if (MALE_IN_A.has(first)) return "m";
  if (first === "женя" || first === "саша") return null;
  // Most Russian female names end in -а/-я (Анна, Вера, Мария); professions in -ница/-щица/-ка are female.
  if (/[ая]$/.test(first) && /^\p{Lu}/u.test(name.trim())) return "f";
  if (/(?:ница|щица|ка)$/.test(first)) return "f";
  return null;
}

/**
 * The voice gender for each speaker of a text or dialogue (null = the narration): from their own lines, else their
 * name; speakers still unknown get the gender the others do not have, so two voices take turns.
 */
export async function castVoices(course: CourseId, lines: { speaker: string | null; text: string }[]): Promise<Map<string | null, Gender>> {
  const out = new Map<string | null, Gender>();
  if (course !== "ru") return out;
  const order: (string | null)[] = [];
  for (const l of lines) if (!order.includes(l.speaker)) order.push(l.speaker);
  const known = new Map<string | null, Gender | null>();
  for (const sp of order) {
    const own = await textGender(
      course,
      lines.filter((l) => l.speaker === sp).map((l) => l.text),
    );
    known.set(sp, own ?? (sp ? nameGender(sp) : null));
  }
  // Unknown speakers: the gender the previous speaker does not have; a lone narrator: by the text.
  let last: Gender | null = null;
  for (const sp of order) {
    let g = known.get(sp) ?? null;
    if (!g) g = last ? (last === "f" ? "m" : "f") : hashGender(lines.map((l) => l.text).join(" "));
    out.set(sp, g);
    last = g;
  }
  return out;
}

/** A gender that stays the same for the same text: cards alternate between the two voices. */
export function hashGender(text: string): Gender {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return h & 1 ? "m" : "f";
}
