// Practice round of a grammar lesson: its exercises plus form drills generated from the word cards' inflection tables.

import { useEffect, useMemo, useRef, useState } from "react";
import { useCourse } from "../lib/course.tsx";
import { display, formAt, LEVELS, shuffle, type Course, type GrammarLesson } from "../lib/content.ts";
import { db } from "../lib/db.ts";
import { LESSON_PASS } from "../lib/activity.ts";
import { back } from "../lib/router.ts";
import { checkAnswer, wrongLetters, type Verdict } from "../lib/text.ts";
import { say } from "../lib/tts.ts";
import { AnswerInput, Empty, Inline, Solution, Speak, TopBar } from "../ui/kit.tsx";
import "./grammar-reading.css";

type Item =
  | { kind: "gap"; text: string; hint: string | null; accepted: string[]; en: string; explain: string }
  | { kind: "choice"; text: string; options: string[]; answer: number; en: string; explain: string }
  | { kind: "drill"; prompt: string; word: string; meaning: string; frame: string | null; accepted: string[] };

type Queued = { item: Item; index: number; repeat: boolean };

function buildItems(course: Course, lesson: GrammarLesson): Item[] {
  const items: Item[] = lesson.exercises.map((x): Item =>
    x.kind === "gap"
      ? { kind: "gap", text: x.text, hint: x.hint, accepted: [x.answer, ...x.accept], en: x.en, explain: x.explain }
      : (() => {
          const order = shuffle(x.options.map((_, i) => i));
          return { kind: "choice", text: x.text, options: order.map((i) => x.options[i]), answer: order.indexOf(x.answer), en: x.en, explain: x.explain };
        })(),
  );
  const max = LEVELS.indexOf(lesson.level);
  for (const d of lesson.drills) {
    const pool = course.words.filter((w) => {
      if (w.pos !== d.pos || LEVELS.indexOf(w.level) > max) return false;
      const f = w.forms as unknown as Record<string, unknown>;
      // Filter values are strings, also for boolean fields ("animate": "true").
      if (d.filter && Object.entries(d.filter).some(([k, v]) => String(f[k]) !== v)) return false;
      const v = formAt(w.forms, d.form);
      return !!v && v !== "—";
    });
    for (const w of shuffle(pool).slice(0, 3))
      items.push({ kind: "drill", prompt: d.prompt, word: display(course.course, w), meaning: w.translations[0], frame: d.frame, accepted: [formAt(w.forms, d.form)!] });
  }
  return shuffle(items);
}

/** Splits a sentence at its "___" gap. */
const splitGap = (text: string): [string, string] => {
  const i = text.indexOf("___");
  return i < 0 ? [text + " ", ""] : [text.slice(0, i), text.slice(i + 3)];
};

type Result = "right" | "near" | "wrong";
const resultOf = (v: Verdict): Result => (v.result === "correct" || v.result === "letters" ? "right" : v.result === "wrong" ? "wrong" : "near");

export default function LessonPractice({ id }: { id?: string }) {
  const course = useCourse();
  const lesson = id ? course.lessonById.get(id) : undefined;
  const [round, setRound] = useState(0);
  const close = () => back(lesson ? `#/lesson/${encodeURIComponent(lesson.id)}` : "#/grammar");
  if (!lesson)
    return (
      <>
        <TopBar close={close} />
        <Empty icon="grammar" title="Lesson not found" />
      </>
    );
  return <Round key={round} course={course} lesson={lesson} onClose={close} onAgain={() => setRound((r) => r + 1)} />;
}

function Round({ course, lesson, onClose, onAgain }: { course: Course; lesson: GrammarLesson; onClose: () => void; onAgain: () => void }) {
  const items = useMemo(() => buildItems(course, lesson), [course, lesson]);
  const [queue, setQueue] = useState<Queued[]>(() => items.map((item, index) => ({ item, index, repeat: false })));
  const [firstTry, setFirstTry] = useState<Record<number, boolean>>({});
  const close = onClose;

  const cur = queue[0];
  const answered = Object.keys(firstTry).length;
  if (!items.length)
    return (
      <>
        <TopBar close={close} />
        <Empty icon="grammar" title="Nothing to practise in this lesson" />
      </>
    );
  if (!cur) return <PracticeEnd lesson={lesson} correct={Object.values(firstTry).filter(Boolean).length} total={items.length} onClose={close} onAgain={onAgain} />;

  const done = (ok: boolean) => {
    const rest = queue.slice(1);
    if (!cur.repeat) {
      setFirstTry((f) => ({ ...f, [cur.index]: ok }));
      if (!ok) rest.push({ ...cur, repeat: true });
    }
    setQueue(rest);
  };

  return (
    <>
      <TopBar close={close} title={lesson.title} />
      <div className="study-progress">
        <span style={{ width: `${Math.round((answered / Math.max(1, items.length)) * 100)}%` }} />
      </div>
      <main className="page full">
        <PracticeItem key={`${cur.index}-${cur.repeat}-${queue.length}`} course={course} q={cur} onDone={done} />
      </main>
    </>
  );
}

function PracticeItem({ course, q, onDone }: { course: Course; q: Queued; onDone: (ok: boolean) => void }) {
  const c = course.course;
  const { item } = q;
  const [value, setValue] = useState("");
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [override, setOverride] = useState(false);

  const result: Result | null = item.kind === "choice" ? (picked === null ? null : picked === item.answer ? "right" : "wrong") : verdict ? (override ? "right" : resultOf(verdict)) : null;
  const solution = item.kind === "choice" ? item.options[item.answer] : item.accepted[0];
  const full = item.kind === "drill" ? (item.frame ? item.frame.replace("___", solution) : solution) : item.text.replace("___", solution);

  const check = () => {
    if (verdict || !value.trim() || item.kind === "choice") return;
    const v = checkAnswer(c, value, item.accepted);
    setVerdict(v);
    if (resultOf(v) !== "wrong") void say(c, full);
  };
  const pick = (i: number) => {
    if (picked !== null || item.kind !== "choice") return;
    setPicked(i);
    if (i === item.answer) void say(c, full);
  };
  const next = () => result && onDone(result === "right");

  const nextRef = useRef(next);
  nextRef.current = next;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
      if (e.key === "Enter") {
        e.preventDefault();
        nextRef.current();
      } else if (item.kind === "choice" && /^[1-4]$/.test(e.key)) pick(Number(e.key) - 1);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const [before, after] = item.kind === "drill" ? splitGap(item.frame ?? "___") : splitGap(item.text);
  const filled = result !== null;

  return (
    <>
      <div className="stack" style={{ gap: 16 }}>
        <div className="prompt">
          {q.repeat && <div className="repeat-tag">Repeat</div>}
          <div className="kicker">{item.kind === "drill" ? "Word form" : item.kind === "choice" ? "Choose" : "Fill the gap"}</div>
          {item.kind === "drill" && (
            <>
              <div style={{ fontWeight: 600 }}>{item.prompt}</div>
              <div className="word md" lang={c}>
                {item.word}
              </div>
              <div className="muted">{item.meaning}</div>
            </>
          )}
          {(item.kind !== "drill" || item.frame) && (
            <div className="practice-text" lang={c}>
              {before}
              {filled ? <span style={{ color: "var(--accent)" }}>{solution}</span> : <span className="cloze-gap">&nbsp;</span>}
              {after}
            </div>
          )}
          {item.kind === "gap" && item.hint && (
            <span className="hint-chip" lang={c}>
              {item.hint}
            </span>
          )}
          {item.kind !== "drill" && <div className="muted">{item.en}</div>}
        </div>

        {item.kind === "choice" ? (
          <div className="options">
            {item.options.map((o, i) => (
              <button key={i} lang={c} className={"option" + (picked !== null ? (i === item.answer ? " right" : i === picked ? " wrong" : "") : "")} disabled={picked !== null} onClick={() => pick(i)}>
                <span className="key">{i + 1}</span>
                {o}
              </button>
            ))}
          </div>
        ) : (
          <AnswerInput course={c} value={value} onChange={setValue} onSubmit={check} state={result} disabled={!!verdict} />
        )}

        {result && (
          <div className={"feedback " + result}>
            {result === "right" && <div>{override ? "Counted as right." : verdict?.note ?? "Correct!"}</div>}
            {result === "near" && verdict && <div>{verdict.note ?? "Almost."}</div>}
            {result === "wrong" && (
              <div className="stack" style={{ gap: 2 }}>
                <div>{picked !== null || value.trim() ? "Not quite. The answer:" : "The answer:"}</div>
                <div className="row" style={{ gap: 4 }}>
                  <Solution text={solution} wrong={item.kind !== "choice" && value.trim() ? wrongLetters(c, solution, value) : []} />
                  <Speak course={c} text={full} />
                </div>
                {item.kind !== "choice" && value.trim() && <div className="small" style={{ color: "var(--muted)" }}>You typed: {value}</div>}
              </div>
            )}
            {item.kind !== "drill" && (
              <div className="small" style={{ color: "var(--text)", fontWeight: 450, marginTop: 6 }}>
                <Inline text={item.explain} />
              </div>
            )}
          </div>
        )}
        {result === "near" && !override && (
          <button className="btn ghost sm" onClick={() => setOverride(true)}>
            Just a typo? Count it as right
          </button>
        )}
      </div>
      <div className="footer-bar">
        {result ? (
          <button className="btn primary" onClick={next}>
            Continue
          </button>
        ) : item.kind !== "choice" ? (
          <>
            <button className="btn outline" onClick={() => setVerdict({ result: "wrong", expected: solution, note: null })}>
              Don't know
            </button>
            <button className="btn primary" onClick={check} disabled={!value.trim()}>
              Check
            </button>
          </>
        ) : null}
      </div>
    </>
  );
}

function PracticeEnd({ lesson, correct, total, onClose, onAgain }: { lesson: GrammarLesson; correct: number; total: number; onClose: () => void; onAgain: () => void }) {
  const course = useCourse();
  const score = total ? correct / total : 0;
  const [prevBest, setPrevBest] = useState<number | null>(null);
  const saved = useRef(false);
  useEffect(() => {
    if (saved.current) return;
    saved.current = true;
    void (async () => {
      const previous = await db.attempts.where("ref").equals(lesson.id).filter((a) => a.kind === "lesson").toArray();
      setPrevBest(previous.reduce((m, a) => Math.max(m, a.score), -1));
      await db.attempts.add({ course: course.course, kind: "lesson", ref: lesson.id, at: Date.now(), correct, total, score, level: lesson.level });
    })();
  }, [course.course, lesson, correct, total, score]);
  const passed = score >= LESSON_PASS;
  const newBest = prevBest !== null && prevBest >= 0 && score > prevBest;
  return (
    <>
      <TopBar close={onClose} />
      <main className="page full">
        <div className="stack center" style={{ gap: 14, paddingTop: 30 }}>
          <div style={{ fontSize: 56 }}>{passed ? "🎉" : "💪"}</div>
          <h1>{passed ? "Lesson passed!" : "Keep practising"}</h1>
          <div className="stat" style={{ alignItems: "center" }}>
            <span className="n">{Math.round(score * 100)} %</span>
            <span className="l">
              {correct} of {total} right the first time
            </span>
          </div>
          {newBest && <div className="chip on" style={{ alignSelf: "center" }}>New best!</div>}
          {!passed && <p className="muted">You pass at {Math.round(LESSON_PASS * 100)} %. Reread the explanation and try again.</p>}
        </div>
        <div className="footer-bar">
          <button className="btn outline" onClick={onClose}>
            Back to lesson
          </button>
          <button className="btn primary" onClick={onAgain}>
            Practise again
          </button>
        </div>
      </main>
    </>
  );
}
