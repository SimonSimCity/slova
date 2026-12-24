// Running a mock test: one section after another, no feedback until the end, then the result and a review.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LANGUAGES } from "../../../content/languages/index.ts";
import { useCourse } from "../lib/course.tsx";
import { rng, shuffle, type CourseId, type Level, type LevelTest } from "../lib/content.ts";
import { db } from "../lib/db.ts";
import { back } from "../lib/router.ts";
import { countWords } from "../lib/text.ts";
import { sequence, stop, toggle, useTts } from "../lib/tts.ts";
import { Bar, Empty, Speak, TopBar } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import { SECTIONS, SECTION_LABEL, sectionCount, type SectionKey } from "./Tests.tsx";
import "./tests-stats.css";

type Step = { kind: "intro"; section: SectionKey } | { kind: SectionKey; i: number };

/** A multiple-choice question of the test, with a key for the answers map. */
type ChoiceQ = { key: string; section: SectionKey; question: string; en: string; options: string[]; answer: number; explain: string; context?: string };

const INTRO: Record<SectionKey, string> = {
  grammar: "Choose the word or form that fits the gap.",
  reading: "Read each text and answer the questions. The glossary explains words above the level.",
  listening: "Listen to each recording (at most twice) and answer the question.",
  writing: "Write a text for each task, then compare it with a model answer and check it against the list.",
  speaking: "Prepare with the questions and phrases, then speak for the given time. Nothing is recorded: check yourself afterwards.",
};

export default function TestRun({ level, sections }: { level: string; sections: string[] }) {
  const course = useCourse();
  const test = course.tests.find((t) => t.level === level);
  if (!test) {
    return (
      <>
        <TopBar close={() => back("#/tests")} />
        <main className="page full">
          <Empty icon="test" title={`No ${level} test`} />
        </main>
      </>
    );
  }
  return <Run course={course.course} test={test} sections={sections} />;
}

function Run({ course, test, sections }: { course: CourseId; test: LevelTest; sections: string[] }) {
  const tts = useTts(course);
  const chosen = useMemo(() => {
    const asked = SECTIONS.filter((s) => sections.includes(s));
    return (asked.length ? asked : SECTIONS).filter((s) => sectionCount(test, s) > 0);
  }, [test, sections]);
  const steps = useMemo<Step[]>(() => chosen.flatMap((s) => [{ kind: "intro", section: s } as Step, ...Array.from({ length: sectionCount(test, s) }, (_, i) => ({ kind: s, i }) as Step)]), [chosen, test]);
  // Option orders, shuffled once per run.
  const orders = useMemo(() => {
    const r = rng(Date.now() % 1_000_000);
    const o: Record<string, number[]> = {};
    const add = (key: string, n: number) => (o[key] = shuffle([...Array(n).keys()], r));
    test.grammar.forEach((g, i) => add(`grammar:${i}`, g.options.length));
    test.reading.forEach((it) => it.questions.forEach((q, qi) => add(`reading:${it.id}:${qi}`, q.options.length)));
    test.listening.forEach((it) => add(`listening:${it.id}`, it.options.length));
    return o;
  }, [test]);

  const [stepIndex, setStepIndex] = useState(0);
  const [choices, setChoices] = useState<Record<string, number | null>>({});
  const [self, setSelf] = useState<Record<string, number>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [finished, setFinished] = useState(false);
  const [start] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (finished) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [finished]);
  useEffect(() => () => stop(), []);

  const step = steps[stepIndex];
  const next = () => {
    stop();
    window.scrollTo(0, 0);
    if (stepIndex + 1 >= steps.length) setFinished(true);
    else setStepIndex(stepIndex + 1);
  };
  const pick = (key: string, i: number | null) => setChoices((c) => ({ ...c, [key]: i }));

  const close = () => {
    if (finished || confirm("Quit the test? Nothing is saved.")) {
      stop();
      back("#/tests");
    }
  };

  const elapsed = Math.floor(((finished ? now : now) - start) / 1000);
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;

  if (finished) return <Result course={course} test={test} sections={chosen} choices={choices} orders={orders} self={self} minutes={Math.round(elapsed / 60)} onClose={close} />;

  const sectionOf = step.kind === "intro" ? step.section : step.kind;
  const inSection = steps.filter((s) => s.kind === sectionOf).length;

  let body: ReactNode;
  if (step.kind === "intro") {
    body = (
      <div className="stack" style={{ gap: 16, paddingTop: 20 }}>
        <div className="card stack">
          <div className="kicker small muted" style={{ fontWeight: 650, textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Part {chosen.indexOf(step.section) + 1} of {chosen.length}
          </div>
          <h1>{SECTION_LABEL[step.section]}</h1>
          <p className="muted" style={{ margin: 0 }}>
            {sectionCount(test, step.section)} {step.section === "reading" ? "texts" : step.section === "writing" || step.section === "speaking" ? "tasks" : "items"}
          </p>
          <p style={{ margin: 0 }}>{INTRO[step.section]}</p>
          {step.section === "listening" && tts !== "ready" && <div className="banner">No {LANGUAGES[course].name} voice on this device: you'll see the transcript instead.</div>}
        </div>
        <div className="footer-bar">
          <button className="btn primary" onClick={next}>
            Start
          </button>
        </div>
      </div>
    );
  } else if (step.kind === "grammar") {
    const g = test.grammar[step.i];
    const key = `grammar:${step.i}`;
    body = (
      <ChoiceStep course={course} index={step.i} total={inSection} options={g.options} order={orders[key]} picked={choices[key]} onPick={(i) => pick(key, i)} onNext={next}>
        <div style={{ fontSize: "1.25rem", fontWeight: 600, lineHeight: 1.45 }} lang={course}>
          {g.text.split("___").map((part, i, all) => (
            <span key={i}>
              {part}
              {i < all.length - 1 && <span className="cloze-gap">&nbsp;</span>}
            </span>
          ))}
        </div>
      </ChoiceStep>
    );
  } else if (step.kind === "reading") {
    const it = test.reading[step.i];
    body = (
      <div className="stack" style={{ gap: 14 }}>
        <Counter index={step.i} total={inSection} />
        <div className="card stack">
          <h2 lang={course}>{it.title}</h2>
          <div className="test-text" lang={course}>
            {it.paragraphs.map((p, i) => (
              <p key={i}>{p.text}</p>
            ))}
          </div>
          {it.glossary.length > 0 && (
            <dl className="glossary" style={{ margin: 0 }}>
              {it.glossary.map((g, i) => (
                <FragmentRow key={i} term={g.form} course={course} def={g.en} />
              ))}
            </dl>
          )}
        </div>
        {it.questions.map((q, qi) => {
          const key = `reading:${it.id}:${qi}`;
          return (
            <div key={qi} className="stack">
              <QuestionText course={course} question={q.question} en={q.en} />
              <Options course={course} options={q.options} order={orders[key]} picked={choices[key]} onPick={(i) => pick(key, i)} />
            </div>
          );
        })}
        <div className="footer-bar">
          <button className="btn primary" onClick={next}>
            Next
          </button>
        </div>
      </div>
    );
  } else if (step.kind === "listening") {
    const it = test.listening[step.i];
    const key = `listening:${it.id}`;
    body = (
      <ChoiceStep course={course} index={step.i} total={inSection} options={it.options} order={orders[key]} picked={choices[key]} onPick={(i) => pick(key, i)} onNext={next} top={<Player key={it.id} course={course} lines={it.lines} available={tts === "ready"} />}>
        <QuestionText course={course} question={it.question} en={it.en} />
      </ChoiceStep>
    );
  } else if (step.kind === "writing") {
    const task = test.writing[step.i];
    body = <Writing key={task.id} course={course} task={task} index={step.i} total={inSection} text={drafts[task.id] ?? ""} onText={(t) => setDrafts((d) => ({ ...d, [task.id]: t }))} onScore={(s) => setSelf((x) => ({ ...x, [task.id]: s }))} onNext={next} />;
  } else {
    const task = test.speaking[step.i];
    body = <Speaking key={task.id} course={course} task={task} index={step.i} total={inSection} onScore={(s) => setSelf((x) => ({ ...x, [task.id]: s }))} onNext={next} />;
  }

  return (
    <>
      <TopBar close={close} title={SECTION_LABEL[sectionOf]} actions={<span className="timer">{clock}</span>} />
      <div className="study-progress">
        <span style={{ width: `${Math.round((stepIndex / steps.length) * 100)}%` }} />
      </div>
      <main className="page full">{body}</main>
    </>
  );
}

function FragmentRow({ term, def, course }: { term: string; def: string; course: CourseId }) {
  return (
    <>
      <dt lang={course}>{term}</dt>
      <dd>{def}</dd>
    </>
  );
}

const Counter = ({ index, total }: { index: number; total: number }) => (
  <div className="muted small" style={{ fontWeight: 600 }}>
    {index + 1} / {total}
  </div>
);

function QuestionText({ course, question, en }: { course: CourseId; question: string; en: string }) {
  const [showEn, setShowEn] = useState(false);
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="grow" style={{ fontWeight: 650, fontSize: "1.08rem" }} lang={course}>
          {question}
        </div>
        <button className={"icon-btn" + (showEn ? " on" : "")} aria-label="Show in English" onClick={() => setShowEn(!showEn)}>
          <Icon name="translate" />
        </button>
      </div>
      {showEn && <div className="muted small">{en}</div>}
    </div>
  );
}

function Options({ course, options, order, picked, onPick }: { course: CourseId; options: string[]; order: number[]; picked: number | null | undefined; onPick: (i: number) => void }) {
  return (
    <div className="options">
      {order.map((oi, n) => (
        <button key={oi} className={"option" + (picked === oi ? " sel" : "")} onClick={() => onPick(oi)} lang={course}>
          <span className="key">{n + 1}</span>
          {options[oi]}
        </button>
      ))}
    </div>
  );
}

function ChoiceStep({ course, index, total, options, order, picked, onPick, onNext, top, children }: { course: CourseId; index: number; total: number; options: string[]; order: number[]; picked: number | null | undefined; onPick: (i: number) => void; onNext: () => void; top?: ReactNode; children: ReactNode }) {
  return (
    <div className="stack" style={{ gap: 16 }}>
      <Counter index={index} total={total} />
      {top}
      {children}
      <Options course={course} options={options} order={order} picked={picked} onPick={onPick} />
      <div className="footer-bar">
        <button className="btn outline" onClick={onNext}>
          Skip
        </button>
        <button className="btn primary" disabled={picked === undefined || picked === null} onClick={onNext}>
          Next
        </button>
      </div>
    </div>
  );
}

/** Plays a recording at most twice; without a voice it shows the transcript. */
function Player({ course, lines, available }: { course: CourseId; lines: { speaker: "A" | "B"; text: string }[]; available: boolean }) {
  const [left, setLeft] = useState(2);
  const [playing, setPlaying] = useState(false);
  const started = useRef(false);
  const play = async () => {
    if (left <= 0 || playing) return;
    setLeft((l) => l - 1);
    setPlaying(true);
    await sequence(
      course,
      lines.map((l) => ({ text: l.text, speaker: l.speaker })),
      { gapMs: 900, onIndex: (i) => i === -1 && setPlaying(false) },
    );
    setPlaying(false);
  };
  useEffect(() => {
    if (available && !started.current) {
      started.current = true;
      void play();
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!available)
    return (
      <div className="card soft stack" style={{ gap: 6 }}>
        <div className="muted tiny">Transcript (no voice on this device)</div>
        {lines.map((l, i) => (
          <div key={i} lang={course}>
            <b>{l.speaker}:</b> {l.text}
          </div>
        ))}
      </div>
    );
  return (
    <div className="stack center" style={{ gap: 6 }}>
      <button className="big-play" aria-label="Play" disabled={left <= 0 || playing} onClick={play} style={{ opacity: left <= 0 && !playing ? 0.4 : 1 }}>
        <Icon name={playing ? "headphones" : "play"} />
      </button>
      <div className="muted small">{playing ? "Playing…" : left > 0 ? `${left} ${left === 1 ? "play" : "plays"} left` : "No plays left"}</div>
    </div>
  );
}

function Checklist({ items, onScore }: { items: string[]; onScore: (s: number) => void }) {
  const [ticked, setTicked] = useState<boolean[]>(items.map(() => false));
  useEffect(() => {
    onScore(items.length ? ticked.filter(Boolean).length / items.length : 0);
  }, [ticked]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="card tight">
      <div className="section-title" style={{ margin: "0 0 4px" }}>
        Check your answer
      </div>
      {items.map((it, i) => (
        <label key={i} className="checkrow">
          <input type="checkbox" checked={ticked[i]} onChange={() => setTicked(ticked.map((t, j) => (j === i ? !t : t)))} />
          <span>
            <InlineMd text={it} />
          </span>
        </label>
      ))}
    </div>
  );
}

/** Checklists put target-language words in *italics*. */
function InlineMd({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*[^*]+\*)/).map((p, i) => (p.startsWith("*") && p.endsWith("*") && p.length > 2 ? <em key={i} style={{ fontStyle: "normal", fontWeight: 600, color: "var(--accent)" }}>{p.slice(1, -1)}</em> : <span key={i}>{p}</span>))}
    </>
  );
}

function TaskText({ course, title, task, taskEn }: { course: CourseId; title: string; task: string; taskEn: string }) {
  const [showEn, setShowEn] = useState(false);
  return (
    <div className="card stack">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <h2 className="grow" lang={course}>
          {title}
        </h2>
        <button className={"icon-btn" + (showEn ? " on" : "")} aria-label="Show in English" onClick={() => setShowEn(!showEn)}>
          <Icon name="translate" />
        </button>
      </div>
      <p style={{ margin: 0, whiteSpace: "pre-line" }} lang={course}>
        {task}
      </p>
      {showEn && <p className="muted small" style={{ margin: 0, whiteSpace: "pre-line" }}>{taskEn}</p>}
    </div>
  );
}

function Sample({ course, sample, sampleEn }: { course: CourseId; sample: string; sampleEn: string }) {
  const [showEn, setShowEn] = useState(false);
  return (
    <div className="card stack">
      <div className="row">
        <div className="grow section-title" style={{ margin: 0 }}>
          Model answer
        </div>
        <Speak course={course} text={sample} />
        <button className={"icon-btn" + (showEn ? " on" : "")} aria-label="Show in English" onClick={() => setShowEn(!showEn)}>
          <Icon name="translate" />
        </button>
      </div>
      <p style={{ margin: 0, whiteSpace: "pre-line" }} lang={course}>
        {sample}
      </p>
      {showEn && <p className="muted small" style={{ margin: 0, whiteSpace: "pre-line" }}>{sampleEn}</p>}
    </div>
  );
}

function Writing({ course, task, index, total, text, onText, onScore, onNext }: { course: CourseId; task: LevelTest["writing"][number]; index: number; total: number; text: string; onText: (t: string) => void; onScore: (s: number) => void; onNext: () => void }) {
  const [review, setReview] = useState(false);
  const n = countWords(text);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <Counter index={index} total={total} />
      <TaskText course={course} title={task.title} task={task.task} taskEn={task.taskEn} />
      <div className="muted small">
        {task.minWords}–{task.maxWords} words · about {task.minutes} min
      </div>
      {!review ? (
        <>
          <textarea className="input" value={text} onChange={(e) => onText(e.target.value)} lang={course} spellCheck={false} autoCapitalize="sentences" placeholder="Write here…" />
          <div className="small" style={{ color: n >= task.minWords && n <= task.maxWords ? "var(--good)" : "var(--muted)", fontWeight: 600 }}>
            {n} {n === 1 ? "word" : "words"}
          </div>
          <div className="footer-bar">
            <button className="btn primary" onClick={() => setReview(true)}>
              Done
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="card soft stack" style={{ gap: 4 }}>
            <div className="section-title" style={{ margin: 0 }}>
              Your text · {n} words
            </div>
            <p style={{ margin: 0, whiteSpace: "pre-line" }} lang={course}>
              {text || <span className="muted">(empty)</span>}
            </p>
          </div>
          <Sample course={course} sample={task.sample} sampleEn={task.sampleEn} />
          <Checklist items={task.checklist} onScore={onScore} />
          <div className="footer-bar">
            <button className="btn primary" onClick={onNext}>
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Speaking({ course, task, index, total, onScore, onNext }: { course: CourseId; task: LevelTest["speaking"][number]; index: number; total: number; onScore: (s: number) => void; onNext: () => void }) {
  const [phase, setPhase] = useState<"prep" | "run" | "review">("prep");
  const [left, setLeft] = useState(task.seconds);
  useEffect(() => {
    if (phase !== "run") return;
    const t = setInterval(() => setLeft((l) => l - 1), 1000);
    return () => clearInterval(t);
  }, [phase]);
  const over = phase === "run" && left <= 0;
  const [showEn, setShowEn] = useState(false);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <Counter index={index} total={total} />
      <TaskText course={course} title={task.title} task={task.task} taskEn={task.taskEn} />
      {phase !== "review" && (
        <>
          <div className="card tight stack" style={{ gap: 6 }}>
            <div className="row">
              <div className="grow section-title" style={{ margin: 0 }}>
                Questions to talk about
              </div>
              <button className={"icon-btn" + (showEn ? " on" : "")} aria-label="Show in English" onClick={() => setShowEn(!showEn)}>
                <Icon name="translate" />
              </button>
            </div>
            {task.questions.map((q, i) => (
              <div key={i} className="example">
                <Speak course={course} text={q.text} />
                <div className="grow">
                  <div className="t" lang={course}>
                    {q.text}
                  </div>
                  {showEn && <div className="e">{q.en}</div>}
                </div>
              </div>
            ))}
          </div>
          <div className="stack" style={{ gap: 6 }}>
            <div className="section-title" style={{ margin: "0 2px" }}>
              Useful phrases
            </div>
            <div className="row wrap" style={{ gap: 8 }}>
              {task.phrases.map((p, i) => (
                <button key={i} className="chip" style={{ whiteSpace: "normal", textAlign: "left" }} onClick={() => toggle(course, p.text)}>
                  <Icon name="speaker" size={14} />
                  <span lang={course}>{p.text}</span>
                  {showEn && <span className="muted"> · {p.en}</span>}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {phase === "prep" && (
        <div className="footer-bar">
          <button className="btn primary" onClick={() => setPhase("run")}>
            <Icon name="mic" /> Start speaking · {Math.round(task.seconds / 60) || 1} min
          </button>
        </div>
      )}
      {phase === "run" && (
        <>
          <div className="card stack center">
            <div className="countdown" style={{ color: over ? "var(--again)" : undefined }}>{over ? "Time's up" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}</div>
            <div className="muted small">{over ? "Finish your sentence, then check yourself." : "Speak out loud. Nothing is recorded."}</div>
          </div>
          <div className="footer-bar">
            <button className={"btn" + (over ? " primary" : " outline")} onClick={() => setPhase("review")}>
              {over ? "Check myself" : "I'm done"}
            </button>
          </div>
        </>
      )}
      {phase === "review" && (
        <>
          <Sample course={course} sample={task.sample} sampleEn={task.sampleEn} />
          <Checklist items={task.checklist} onScore={onScore} />
          <div className="footer-bar">
            <button className="btn primary" onClick={onNext}>
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function allChoices(test: LevelTest, sections: SectionKey[]): ChoiceQ[] {
  const out: ChoiceQ[] = [];
  if (sections.includes("grammar")) test.grammar.forEach((g, i) => out.push({ key: `grammar:${i}`, section: "grammar", question: g.text, en: g.en, options: g.options, answer: g.answer, explain: g.explain }));
  if (sections.includes("reading")) test.reading.forEach((it) => it.questions.forEach((q, qi) => out.push({ key: `reading:${it.id}:${qi}`, section: "reading", question: q.question, en: q.en, options: q.options, answer: q.answer, explain: q.explain, context: it.title })));
  if (sections.includes("listening")) test.listening.forEach((it) => out.push({ key: `listening:${it.id}`, section: "listening", question: it.question, en: it.en, options: it.options, answer: it.answer, explain: it.explain, context: it.lines.map((l) => `${l.speaker}: ${l.text}`).join("\n") }));
  return out;
}

function Result({ course, test, sections, choices, self, minutes, onClose }: { course: CourseId; test: LevelTest; sections: SectionKey[]; choices: Record<string, number | null>; orders: Record<string, number[]>; self: Record<string, number>; minutes: number; onClose: () => void }) {
  const qs = useMemo(() => allChoices(test, sections), [test, sections]);
  const scores = useMemo(() => {
    const s: Partial<Record<SectionKey, number>> = {};
    for (const sec of sections) {
      if (sec === "writing" || sec === "speaking") {
        const tasks = test[sec];
        s[sec] = tasks.length ? tasks.reduce((a, t) => a + (self[t.id] ?? 0), 0) / tasks.length : 0;
      } else {
        const mine = qs.filter((q) => q.section === sec);
        s[sec] = mine.length ? mine.filter((q) => choices[q.key] === q.answer).length / mine.length : 0;
      }
    }
    return s;
  }, [qs, sections, test, choices, self]);
  const overall = sections.length ? sections.reduce((a, s) => a + (scores[s] ?? 0), 0) / sections.length : 0;
  const correct = qs.filter((q) => choices[q.key] === q.answer).length;
  const saved = useRef(false);
  useEffect(() => {
    if (saved.current) return;
    saved.current = true;
    void db.attempts.add({ course, kind: "test", ref: test.id, at: Date.now(), correct, total: qs.length, score: overall, detail: scores as Record<string, number>, level: test.level as Level });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [showReview, setShowReview] = useState(false);
  const verdict = overall >= 0.7 ? "Level reached" : overall >= 0.5 ? "Nearly" : "Keep practising";
  const selfAssessed = sections.some((s) => s === "writing" || s === "speaking");
  return (
    <>
      <TopBar close={onClose} title={`${test.level} mock test`} />
      <main className="page full">
        <div className="stack center" style={{ gap: 6, paddingTop: 16 }}>
          <Icon name="trophy" size={44} />
          <div style={{ fontSize: "2.6rem", fontWeight: 750, letterSpacing: "-0.02em" }}>{Math.round(overall * 100)} %</div>
          <h1>{verdict}</h1>
          <div className="muted small">
            {minutes} min{qs.length > 0 && ` · ${correct} of ${qs.length} questions right`}
          </div>
        </div>
        <div className="card stack">
          {sections.map((s) => (
            <div key={s} className="stack" style={{ gap: 4 }}>
              <div className="spread small">
                <span style={{ fontWeight: 600 }}>
                  {SECTION_LABEL[s]}
                  {(s === "writing" || s === "speaking") && <span className="muted"> · self-assessed</span>}
                </span>
                <span>{Math.round((scores[s] ?? 0) * 100)} %</span>
              </div>
              <Bar value={scores[s] ?? 0} color={(scores[s] ?? 0) >= 0.7 ? "var(--good)" : (scores[s] ?? 0) >= 0.5 ? "var(--hard)" : "var(--again)"} />
            </div>
          ))}
          {selfAssessed && <p className="muted tiny" style={{ margin: 0 }}>Writing and speaking count the points you ticked on the checklist.</p>}
        </div>
        {qs.length > 0 && (
          <button className="btn outline block" onClick={() => setShowReview(!showReview)}>
            {showReview ? "Hide answers" : "Review answers"}
          </button>
        )}
        {showReview && (
          <div className="stack" style={{ gap: 14 }}>
            {sections
              .filter((s) => qs.some((q) => q.section === s))
              .map((s) => (
                <div key={s} className="stack" style={{ gap: 10 }}>
                  <div className="section-title">{SECTION_LABEL[s]}</div>
                  {qs
                    .filter((q) => q.section === s)
                    .map((q) => {
                      const picked = choices[q.key];
                      const ok = picked === q.answer;
                      return (
                        <div key={q.key} className={"review-item " + (ok ? "ok" : "bad")}>
                          {q.context && s === "reading" && <div className="muted tiny">{q.context}</div>}
                          {q.context && s === "listening" && (
                            <div className="muted small" style={{ whiteSpace: "pre-line" }} lang={course}>
                              {q.context}
                            </div>
                          )}
                          <div style={{ fontWeight: 600 }} lang={course}>
                            {q.question}
                          </div>
                          <div className="muted small">{q.en}</div>
                          <div className="small" style={{ marginTop: 4 }}>
                            {picked === null || picked === undefined ? (
                              <span className="muted">Skipped</span>
                            ) : (
                              <span style={{ color: ok ? "var(--good)" : "var(--again)" }} lang={course}>
                                {ok ? "✓ " : "✗ "}
                                {q.options[picked]}
                              </span>
                            )}
                            {!ok && (
                              <span lang={course}>
                                {" "}
                                → <b>{q.options[q.answer]}</b>
                              </span>
                            )}
                          </div>
                          <div className="small muted">
                            <InlineMd text={q.explain} />
                          </div>
                        </div>
                      );
                    })}
                </div>
              ))}
          </div>
        )}
        <div className="footer-bar">
          <button className="btn primary" onClick={onClose}>
            Close
          </button>
        </div>
      </main>
    </>
  );
}
