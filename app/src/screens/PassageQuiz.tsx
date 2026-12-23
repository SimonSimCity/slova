// Comprehension quiz of a reading text: one question at a time, explanation after each answer.

import { useEffect, useMemo, useRef, useState } from "react";
import { useCourse } from "../lib/course.tsx";
import { shuffle, type ReadingText } from "../lib/content.ts";
import { db } from "../lib/db.ts";
import { TEXT_PASS } from "../lib/activity.ts";
import { back } from "../lib/router.ts";
import { Empty, Inline, TopBar } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import "./grammar-reading.css";

export default function PassageQuiz({ id }: { id?: string }) {
  const course = useCourse();
  const text = id ? course.textById.get(id) : undefined;
  const [round, setRound] = useState(0);
  const close = () => back(text ? `#/text/${encodeURIComponent(text.id)}` : "#/read");
  if (!text || !text.questions.length)
    return (
      <>
        <TopBar close={close} />
        <Empty icon="read" title="No quiz for this text" />
      </>
    );
  return <Quiz key={round} text={text} onClose={close} onAgain={() => setRound((r) => r + 1)} />;
}

function Quiz({ text, onClose, onAgain }: { text: ReadingText; onClose: () => void; onAgain: () => void }) {
  const course = useCourse();
  const c = course.course;
  const questions = useMemo(
    () =>
      text.questions.map((q) => {
        const order = shuffle(q.options.map((_, i) => i));
        return { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
      }),
    [text],
  );
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [english, setEnglish] = useState(false);
  const [correct, setCorrect] = useState(0);
  const [finished, setFinished] = useState(false);
  const q = questions[i];

  const pick = (k: number) => {
    if (picked !== null) return;
    setPicked(k);
    if (k === q.answer) setCorrect((n) => n + 1);
  };
  const next = () => {
    if (picked === null) return;
    if (i + 1 >= questions.length) setFinished(true);
    else {
      setI(i + 1);
      setPicked(null);
      setEnglish(false);
    }
  };

  const keys = useRef({ pick, next });
  keys.current = { pick, next };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Enter") keys.current.next();
      else if (/^[1-4]$/.test(e.key)) keys.current.pick(Number(e.key) - 1);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (finished) return <QuizEnd text={text} correct={correct} total={questions.length} onClose={onClose} onAgain={onAgain} />;

  return (
    <>
      <TopBar close={onClose} title={text.title} />
      <div className="study-progress">
        <span style={{ width: `${Math.round(((i + (picked !== null ? 1 : 0)) / questions.length) * 100)}%` }} />
      </div>
      <main className="page full">
        <div className="stack" style={{ gap: 16 }}>
          <div className="prompt">
            <div className="kicker">
              Question {i + 1} of {questions.length}
            </div>
            <div style={{ fontSize: "1.3rem", fontWeight: 600 }} lang={c}>
              {q.question}
            </div>
            {english ? (
              <div className="muted">{q.en}</div>
            ) : (
              <button className="btn ghost sm" onClick={() => setEnglish(true)}>
                <Icon name="translate" /> Show in English
              </button>
            )}
          </div>
          <div className="options">
            {q.options.map((o, k) => (
              <button key={k} lang={c} className={"option" + (picked !== null ? (k === q.answer ? " right" : k === picked ? " wrong" : "") : "")} disabled={picked !== null} onClick={() => pick(k)}>
                <span className="key">{k + 1}</span>
                {o}
              </button>
            ))}
          </div>
          {picked !== null && (
            <div className={"feedback " + (picked === q.answer ? "right" : "wrong")}>
              <div>{picked === q.answer ? "Right!" : "Not quite."}</div>
              <div className="small" style={{ color: "var(--text)", fontWeight: 450, marginTop: 4 }}>
                <Inline text={q.explain} />
              </div>
            </div>
          )}
        </div>
        <div className="footer-bar">
          {picked !== null && (
            <button className="btn primary" onClick={next}>
              {i + 1 >= questions.length ? "See result" : "Next"}
            </button>
          )}
        </div>
      </main>
    </>
  );
}

function QuizEnd({ text, correct, total, onClose, onAgain }: { text: ReadingText; correct: number; total: number; onClose: () => void; onAgain: () => void }) {
  const course = useCourse();
  const score = total ? correct / total : 0;
  const saved = useRef(false);
  useEffect(() => {
    if (saved.current) return;
    saved.current = true;
    void db.attempts.add({ course: course.course, kind: "text", ref: text.id, at: Date.now(), correct, total, score, level: text.level });
  }, [course.course, text, correct, total, score]);
  const passed = score >= TEXT_PASS;
  return (
    <>
      <TopBar close={onClose} />
      <main className="page full">
        <div className="stack center" style={{ gap: 14, paddingTop: 30 }}>
          <div style={{ fontSize: 56 }}>{passed ? "📖" : "🔁"}</div>
          <h1>{passed ? "Text understood!" : "Read it once more"}</h1>
          <div className="stat" style={{ alignItems: "center" }}>
            <span className="n">{Math.round(score * 100)} %</span>
            <span className="l">
              {correct} of {total} right
            </span>
          </div>
          {!passed && <p className="muted">Turn on the translation and listen to the text, then try the quiz again.</p>}
        </div>
        <div className="footer-bar">
          <button className="btn outline" onClick={onClose}>
            Back to text
          </button>
          <button className="btn primary" onClick={onAgain}>
            Try again
          </button>
        </div>
      </main>
    </>
  );
}
