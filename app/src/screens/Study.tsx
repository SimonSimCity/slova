// Study session: new words are introduced, then quizzed; every card ends with a rating that feeds FSRS.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCourse } from "../lib/course.tsx";
import { display, type Course, type WordEntry } from "../lib/content.ts";
import { db, setFlags, type ReviewState } from "../lib/db.ts";
import { APP_LANGUAGES } from "../lib/lang/index.ts";
import { back } from "../lib/router.ts";
import { buildQueue, formatInterval, getState, isDifficult, makeQuiz, markIntroduced, plan, preview, Rating, requeuePosition, review, type Grade, type Quiz, type QueueItem } from "../lib/srs.ts";
import { checkAnswer, fold, wrongLetters, type Verdict } from "../lib/text.ts";
import { pauseListening, prefetch, say, toggle, useCanListen, useSpeaking } from "../lib/tts.ts";
import { AnswerInput, Empty, Loading, Sheet, Solution, Speak, TopBar, toast } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import { WordBody, WordHead, WordMeta } from "../ui/WordView.tsx";

type Mode = "normal" | "extra" | "difficult";
type Summary = { rated: number; correct: number; fresh: number; known: number; start: number };

export default function Study({ mode }: { mode: Mode }) {
  const course = useCourse();
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [done, setDone] = useState(0);
  const [summary, setSummary] = useState<Summary>({ rated: 0, correct: 0, fresh: 0, known: 0, start: Date.now() });
  const extra = mode === "difficult";
  // "Keep going" rounds: each one allows 5 more new words and 50 more reviews than the daily limits.
  const [rounds, setRounds] = useState(mode === "extra" ? 1 : 0);

  const load = useCallback(async () => {
    let q: QueueItem[];
    if (mode === "difficult") {
      const states = await db.states.where("course").equals(course.course).toArray();
      q = states
        .filter((s) => isDifficult(s) && course.byId.has(s.wordId))
        .sort((a, b) => b.lapses - a.lapses)
        .slice(0, 20)
        .map((s) => ({ wordId: s.wordId, kind: "quiz" }));
    } else q = buildQueue(await plan(course, rounds * 5));
    setQueue(q);
    setTotal(q.length);
    setDone(0);
    setSummary({ rated: 0, correct: 0, fresh: 0, known: 0, start: Date.now() });
  }, [course, mode, rounds]);

  useEffect(() => {
    void load();
  }, [load]);

  const close = () => back("#/learn");

  // The next card's word, made ahead of time with a natural voice, so it plays without a wait.
  const nextId = queue?.[1]?.wordId;
  useEffect(() => {
    const w = nextId ? course.byId.get(nextId) : undefined;
    if (w) prefetch(course.course, display(course.course, w));
  }, [nextId, course]);

  if (!queue) return <Loading />;
  const item = queue[0];
  if (!item) return <SessionEnd course={course} summary={summary} empty={total === 0} mode={mode} rounds={rounds} onMore={() => setRounds((r) => r + 1)} onClose={close} />;

  const advance = (next: QueueItem[], counted: boolean) => {
    setQueue(next);
    if (counted) setDone((d) => d + 1);
  };

  return (
    <>
      <StudyCard
        key={item.wordId + item.kind + done + queue.length}
        course={course}
        item={item}
        extra={extra}
        progress={total ? done / Math.max(total, done + queue.length) : 0}
        onClose={close}
        onIntroDone={(known) => {
          const rest = queue.slice(1);
          if (known) {
            setSummary((s) => ({ ...s, known: s.known + 1 }));
            return advance(rest, true);
          }
          const q = [...rest];
          q.splice(Math.min(3, q.length), 0, { wordId: item.wordId, kind: "quiz" });
          setSummary((s) => ({ ...s, fresh: s.fresh + 1 }));
          advance(q, false);
        }}
        onRated={(s, rating) => {
          const rest = queue.slice(1);
          setSummary((x) => ({ ...x, rated: x.rated + 1, correct: x.correct + (rating > Rating.Again ? 1 : 0) }));
          if (extra) {
            if (rating === Rating.Again) rest.splice(Math.min(3, rest.length), 0, item);
            return advance(rest, rating !== Rating.Again);
          }
          const pos = requeuePosition(s);
          if (pos >= 0) {
            rest.splice(Math.min(pos, rest.length), 0, item);
            return advance(rest, false);
          }
          advance(rest, true);
        }}
        onRemove={() => advance(queue.filter((q) => q.wordId !== item.wordId), true)}
      />
    </>
  );
}

function StudyCard({ course, item, extra, progress, onClose, onIntroDone, onRated, onRemove }: { course: Course; item: QueueItem; extra: boolean; progress: number; onClose: () => void; onIntroDone: (known: boolean) => void; onRated: (s: ReviewState, r: Grade) => void; onRemove: () => void }) {
  const w = course.byId.get(item.wordId)!;
  const [state, setState] = useState<ReviewState | null>(null);
  const [details, setDetails] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    void getState(course.course, item.wordId).then(setState);
  }, [course.course, item.wordId]);
  if (!state || !w) return <Loading />;

  const flag = async (f: "known" | "suspended") => {
    await setFlags(course.course, w.id, { [f]: true });
    setMenu(false);
    onRemove();
  };

  return (
    <>
      <TopBar
        close={onClose}
        actions={
          <>
            <button
              className={"icon-btn" + (state.favorite ? " on" : "")}
              aria-label="Favourite"
              onClick={async () => {
                await setFlags(course.course, w.id, { favorite: !state.favorite });
                setState({ ...state, favorite: !state.favorite });
              }}
            >
              <Icon name="star" filled={state.favorite} />
            </button>
            <button className="icon-btn" aria-label="More" onClick={() => setMenu(true)}>
              <Icon name="more" />
            </button>
          </>
        }
      >
        <div style={{ flex: 3 }} />
      </TopBar>
      <div className="study-progress">
        <span style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      <main className="page full">
        {item.kind === "intro" ? (
          <Intro course={course} w={w} state={state} onDone={onIntroDone} />
        ) : (
          <QuizCard course={course} w={w} state={state} extra={extra} onRated={onRated} onDetails={() => setDetails(true)} />
        )}
      </main>
      {details && (
        <Sheet onClose={() => setDetails(false)}>
          <div className="stack" style={{ gap: 14 }}>
            <WordMeta course={course.course} w={w} />
            <WordHead course={course.course} w={w} />
            <WordBody course={course.course} w={w} />
          </div>
        </Sheet>
      )}
      {menu && (
        <Sheet onClose={() => setMenu(false)}>
          <div className="list">
            <button className="list-item" onClick={() => (setMenu(false), setDetails(true))}>
              <Icon name="eye" /> <span className="main">All details</span>
            </button>
            <button className="list-item" onClick={() => flag("known")}>
              <Icon name="check" /> <span className="main">I know this word: don't ask again</span>
            </button>
            <button className="list-item" onClick={() => flag("suspended")}>
              <Icon name="pause" /> <span className="main">Suspend this card</span>
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

function Intro({ course, w, state, onDone }: { course: Course; w: WordEntry; state: ReviewState; onDone: (known: boolean) => void }) {
  useEffect(() => {
    void say(course.course, display(course.course, w));
  }, [course.course, w]);
  useKeys({ Enter: () => go() });
  const go = async () => {
    await markIntroduced(state);
    onDone(false);
  };
  return (
    <>
      <div className="stack" style={{ gap: 14 }}>
        <div className="row spread">
          <span className="kicker" style={{ fontSize: "0.8rem", fontWeight: 650, color: "var(--accent)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            New word
          </span>
        </div>
        <WordMeta course={course.course} w={w} />
        <WordHead course={course.course} w={w} />
        <WordBody course={course.course} w={w} examples={2} />
      </div>
      <div className="footer-bar">
        <button
          className="btn outline"
          onClick={async () => {
            await setFlags(course.course, w.id, { known: true });
            toast("Marked as known: it won't be quizzed. The word's page can undo this.");
            onDone(true);
          }}
        >
          I know it
        </button>
        <button className="btn primary" onClick={go}>
          Continue
        </button>
      </div>
    </>
  );
}

/** Keyboard shortcuts for the current card. */
function useKeys(map: Record<string, () => void>) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA";
      if (typing && e.key !== "Enter") return;
      if (typing && e.key === "Enter") return; // inputs submit themselves
      const f = ref.current[e.key === " " ? "Space" : e.key];
      if (f && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        f();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
}

type Outcome = { suggested: Grade | null; verdict?: Verdict; typed?: string; picked?: number };

function QuizCard({ course, w, state, extra, onRated, onDetails }: { course: Course; w: WordEntry; state: ReviewState; extra: boolean; onRated: (s: ReviewState, r: Grade) => void; onDetails: () => void }) {
  const canListen = useCanListen(course.course);
  const [noListen, setNoListen] = useState(false);
  const quiz = useMemo(() => makeQuiz(course, w, state, { listening: canListen && !noListen }), [course, w, state, noListen]); // eslint-disable-line react-hooks/exhaustive-deps
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [flipped, setFlipped] = useState(false);
  const started = useRef(Date.now());

  const finish = (o: Outcome) => {
    setOutcome(o);
    if (o.suggested === Rating.Again) navigator.vibrate?.([30, 40, 30]);
    else if (o.suggested) navigator.vibrate?.(15);
  };

  const rate = async (r: Grade) => {
    const next = await review(state, r, quiz.mode, Date.now() - started.current, extra);
    onRated(next, r);
  };

  const answered = outcome !== null || (quiz.mode === "flash" && flipped);

  return (
    <>
      <div className="stack" style={{ gap: 16 }}>
        <QuizBody course={course} w={w} quiz={quiz} outcome={outcome} flipped={flipped} onFlip={() => setFlipped(true)} onFinish={finish} onSkipListening={() => setNoListen(true)} />
        {answered && (
          <div className="stack" style={{ gap: 12 }}>
            {quiz.mode !== "flash" && (
              <div className="card tight">
                <WordMeta course={course.course} w={w} />
                <div style={{ marginTop: 8 }}>
                  <WordHead course={course.course} w={w} big={false} />
                </div>
                <button className="btn ghost sm" style={{ marginTop: 6, paddingLeft: 0 }} onClick={onDetails}>
                  All details <Icon name="chevron" size={16} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="footer-bar" style={{ flexDirection: "column" }}>
        {answered ? (
          <Ratings state={state} suggested={outcome?.suggested ?? null} onRate={rate} extra={extra} />
        ) : quiz.mode === "flash" ? (
          <button className="btn primary block" onClick={() => setFlipped(true)}>
            Show answer
          </button>
        ) : null}
      </div>
    </>
  );
}

const RATING_UI: { r: Grade; label: string; cls: string }[] = [
  { r: Rating.Again as Grade, label: "Again", cls: "again" },
  { r: Rating.Hard as Grade, label: "Hard", cls: "hard" },
  { r: Rating.Good as Grade, label: "Good", cls: "good" },
  { r: Rating.Easy as Grade, label: "Easy", cls: "easy" },
];

function Ratings({ state, suggested, onRate, extra }: { state: ReviewState; suggested: Grade | null; onRate: (r: Grade) => void; extra: boolean }) {
  const now = Date.now();
  const p = useMemo(() => preview(state, now), [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const go = (r: Grade) => {
    if (busy) return;
    setBusy(true);
    onRate(r);
  };
  useKeys({ "1": () => go(Rating.Again as Grade), "2": () => go(Rating.Hard as Grade), "3": () => go(Rating.Good as Grade), "4": () => go(Rating.Easy as Grade), Enter: () => go(suggested ?? (Rating.Good as Grade)), Space: () => go(suggested ?? (Rating.Good as Grade)) });
  return (
    <div className="ratings">
      {RATING_UI.map(({ r, label, cls }) => (
        <button key={r} className={`rating ${cls}` + (suggested === r ? " suggested" : "")} onClick={() => go(r)} disabled={busy}>
          {label}
          {!extra && <span className="iv">{formatInterval(p[r] - now)}</span>}
        </button>
      ))}
    </div>
  );
}

function QuizBody({ course, w, quiz, outcome, flipped, onFlip, onFinish, onSkipListening }: { course: Course; w: WordEntry; quiz: Quiz; outcome: Outcome | null; flipped: boolean; onFlip: () => void; onFinish: (o: Outcome) => void; onSkipListening: () => void }) {
  const c = course.course;
  switch (quiz.mode) {
    case "flash":
      return <Flash course={course} w={w} direction={quiz.direction} flipped={flipped} onFlip={onFlip} />;
    case "choice":
    case "listen":
      return <Choice course={course} w={w} quiz={quiz} outcome={outcome} onFinish={onFinish} onSkipListening={onSkipListening} />;
    case "type":
      return (
        <Typed course={course} w={w} accepted={quiz.accepted} outcome={outcome} onFinish={onFinish} kicker="Translate">
          <div className="en">{quiz.prompt}</div>
          <div className="muted small">{APP_LANGUAGES[c].posHint?.[w.pos] ?? w.pos}</div>
        </Typed>
      );
    case "cloze":
      return (
        <Typed course={course} w={w} accepted={quiz.accepted} outcome={outcome} onFinish={onFinish} kicker="Fill the gap">
          <div style={{ fontSize: "1.3rem", fontWeight: 600, lineHeight: 1.45 }} lang={c}>
            {quiz.before}
            {outcome ? <span style={{ color: "var(--accent)" }}>{quiz.accepted[0]}</span> : <span className="cloze-gap">&nbsp;</span>}
            {quiz.after}
          </div>
          <div className="muted">{quiz.en}</div>
          <div className="muted small">
            {w.translations[0]} · {display(c, w)[0]}…
          </div>
        </Typed>
      );
    case "forms":
      return (
        <Typed course={course} w={w} accepted={quiz.accepted} outcome={outcome} onFinish={onFinish} kicker="Word form">
          <div className="word md" lang={c}>
            {display(c, w)}
          </div>
          <div className="muted">{w.translations[0]}</div>
          <div style={{ fontWeight: 650 }}>→ {quiz.label}</div>
          {quiz.frame && (
            <div style={{ fontSize: "1.2rem" }} lang={c}>
              {quiz.frame.replace("___", outcome ? quiz.accepted[0] : "…")}
            </div>
          )}
        </Typed>
      );
  }
}

function Flash({ course, w, direction, flipped, onFlip }: { course: Course; w: WordEntry; direction: "toEn" | "fromEn"; flipped: boolean; onFlip: () => void }) {
  const c = course.course;
  useEffect(() => {
    if (direction === "toEn") void say(c, display(c, w));
  }, [c, w, direction]);
  useEffect(() => {
    if (flipped && direction === "fromEn") void say(c, display(c, w));
  }, [flipped, c, w, direction]);
  useKeys(flipped ? {} : { Space: onFlip, Enter: onFlip });
  return (
    <div className="stack" style={{ gap: 14 }}>
      <button className="card" style={{ minHeight: 170, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={onFlip}>
        <div className="prompt">
          <div className="kicker">{direction === "toEn" ? "What does it mean?" : `Say it in ${course.name}`}</div>
          {direction === "toEn" ? (
            <div className="word" lang={c}>
              {display(c, w)}
            </div>
          ) : (
            <>
              <div className="en">{w.translations.join("; ")}</div>
              <div className="muted small">{w.pos}</div>
            </>
          )}
          {!flipped && <div className="muted small">Tap to reveal</div>}
        </div>
      </button>
      {flipped && (
        <div className="stack" style={{ gap: 14 }}>
          <WordMeta course={c} w={w} />
          <WordHead course={c} w={w} />
          <WordBody course={c} w={w} examples={2} />
        </div>
      )}
    </div>
  );
}

function Choice({ course, w, quiz, outcome, onFinish, onSkipListening }: { course: Course; w: WordEntry; quiz: Extract<Quiz, { mode: "choice" | "listen" }>; outcome: Outcome | null; onFinish: (o: Outcome) => void; onSkipListening: () => void }) {
  const c = course.course;
  const listen = quiz.mode === "listen";
  const playing = useSpeaking(c, display(c, w));
  useEffect(() => {
    void say(c, display(c, w));
  }, [c, w]);
  const pick = (i: number) => {
    if (outcome) return;
    onFinish({ suggested: (i === quiz.answer ? Rating.Good : Rating.Again) as Grade, picked: i });
  };
  useKeys(outcome ? {} : Object.fromEntries(quiz.options.map((_, i) => [String(i + 1), () => pick(i)])));
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="prompt">
        <div className="kicker">{listen ? "What do you hear?" : "What does it mean?"}</div>
        {listen ? (
          <>
            <button className="big-play" aria-label={playing ? "Stop" : "Play"} onClick={() => toggle(c, display(c, w))}>
              <Icon name={playing ? "stop" : "speaker"} />
            </button>
            <button className="btn ghost sm" onClick={() => say(c, display(c, w), { rate: 0.7 })}>
              <Icon name="turtle" /> Slower
            </button>
            {outcome && (
              <div className="word md" lang={c}>
                {display(c, w)}
              </div>
            )}
          </>
        ) : (
          <div className="row" style={{ justifyContent: "center" }}>
            <div className="word" lang={c}>
              {display(c, w)}
            </div>
            <Speak course={c} text={display(c, w)} />
          </div>
        )}
      </div>
      <div className="options">
        {quiz.options.map((o, i) => (
          <button key={i} className={"option" + (outcome ? (i === quiz.answer ? " right" : i === outcome.picked ? " wrong" : "") : "")} disabled={!!outcome} onClick={() => pick(i)}>
            <span className="key">{i + 1}</span>
            {o}
          </button>
        ))}
      </div>
      {listen && !outcome && (
        <button
          className="btn ghost sm"
          onClick={() => {
            pauseListening(30);
            onSkipListening();
          }}
        >
          <Icon name="mute" /> Can't listen now (30 min)
        </button>
      )}
    </div>
  );
}

const SUGGEST: Record<Verdict["result"], Grade> = {
  correct: Rating.Good as Grade,
  letters: Rating.Good as Grade,
  article: Rating.Hard as Grade,
  typo: Rating.Hard as Grade,
  wrong: Rating.Again as Grade,
};

function Typed({ course, w, accepted, outcome, onFinish, kicker, children }: { course: Course; w: WordEntry; accepted: string[]; outcome: Outcome | null; onFinish: (o: Outcome) => void; kicker: string; children: React.ReactNode }) {
  const c = course.course;
  const [value, setValue] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const check = () => {
    if (outcome) return;
    let v = checkAnswer(c, value, accepted);
    // Typing the word in another form (cartea for carte, книгу for книга): the word is known, the form is not asked for.
    if (kicker === "Translate" && (v.result === "wrong" || v.result === "typo") && course.formsOf.get(w.id)?.has(fold(c, value.trim()))) {
      v = { result: "typo", expected: accepted[0], note: `That's a form of this word. The dictionary form is ${accepted[0]}.` };
    }
    if (v.result === "wrong" && value.trim()) {
      // Another card that also fits the prompt: let the learner try again.
      const other = course.formIndex.get(fold(c, value.trim()))?.map((id) => course.byId.get(id)!).find((x) => x.id !== w.id && x.translations.some((t) => w.translations.includes(t)));
      if (other && !hint) {
        setHint(`${display(c, other)} also means “${w.translations[0]}”, but this card is a different word. Try again?`);
        return;
      }
    }
    onFinish({ suggested: SUGGEST[v.result], verdict: v, typed: value });
    if (v.result !== "wrong") void say(c, accepted[0]);
  };
  const giveUp = () => onFinish({ suggested: Rating.Again as Grade, verdict: { result: "wrong", expected: accepted[0], note: null }, typed: "" });
  const v = outcome?.verdict;
  const cls = v ? (v.result === "correct" || v.result === "letters" ? "right" : v.result === "wrong" ? "wrong" : "near") : null;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="prompt">
        <div className="kicker">{kicker}</div>
        {children}
      </div>
      <AnswerInput course={c} value={value} onChange={setValue} onSubmit={outcome ? () => {} : check} state={cls as "right" | "wrong" | "near" | null} disabled={!!outcome} />
      {hint && !outcome && <div className="feedback near">{hint}</div>}
      {v && (
        <div className={"feedback " + cls}>
          {v.result === "correct" && <div>Correct!</div>}
          {v.note && <div>{v.note}</div>}
          {v.result === "wrong" && (
            <div className="stack" style={{ gap: 2 }}>
              <div>{outcome?.typed ? "Not quite. The answer:" : "The answer:"}</div>
              <div className="row" style={{ gap: 4 }}>
                <Solution text={v.expected} wrong={outcome?.typed ? wrongLetters(c, v.expected, outcome.typed) : []} />
                <Speak course={c} text={v.expected} />
              </div>
              {outcome?.typed && <div className="small" style={{ color: "var(--muted)" }}>You typed: {outcome.typed}</div>}
            </div>
          )}
        </div>
      )}
      {!outcome && (
        <div className="row">
          <button className="btn outline grow" onClick={giveUp}>
            Don't know
          </button>
          <button className="btn primary grow" onClick={check} disabled={!value.trim()}>
            Check
          </button>
        </div>
      )}
    </div>
  );
}

function SessionEnd({ course, summary, empty, mode, rounds, onMore, onClose }: { course: Course; summary: Summary; empty: boolean; mode: Mode; rounds: number; onMore: () => void; onClose: () => void }) {
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (mode === "difficult") return;
    void plan(course, (rounds + 1) * 5).then((p) => setMore(p.newWords.length + p.reviews.length + p.learning.length > 0));
  }, [course, mode, rounds]);
  const minutes = Math.max(1, Math.round((Date.now() - summary.start) / 60_000));
  // "Right" counts quiz answers only: words marked "I know it" are never quizzed, so a session of them has no score.
  const tiles: [string | number, string][] = [
    [summary.fresh, "new words"],
    ...(summary.known ? [[summary.known, "already known"] as [number, string]] : []),
    ...(summary.rated
      ? [
          [summary.rated, "answers"],
          [Math.round((summary.correct / summary.rated) * 100) + "%", "right"],
        ] as [string | number, string][]
      : []),
  ];
  return (
    <>
      <TopBar close={onClose} />
      <main className="page full">
        {empty ? (
          <Empty icon="check" title={mode === "difficult" ? "No difficult words" : "Nothing to study right now"}>
            {mode === "difficult" ? "Words you keep forgetting show up here." : "Come back later, or take on a few more words."}
          </Empty>
        ) : (
          <div className="stack center" style={{ gap: 18, paddingTop: 30 }}>
            <div style={{ fontSize: 56 }}>🎉</div>
            <h1>Done!</h1>
            <div className="grid3" style={{ gridTemplateColumns: `repeat(${tiles.length}, 1fr)` }}>
              {tiles.map(([n, l]) => (
                <div key={l} className="card tight stat">
                  <span className="n">{n}</span>
                  <span className="l">{l}</span>
                </div>
              ))}
            </div>
            <div className="muted">
              {minutes} minute{minutes === 1 ? "" : "s"}
            </div>
          </div>
        )}
        <div className="footer-bar">
          <button className="btn outline" onClick={onClose}>
            Close
          </button>
          {more && (
            <button className="btn primary" onClick={onMore}>
              Keep going
            </button>
          )}
        </div>
      </main>
    </>
  );
}
