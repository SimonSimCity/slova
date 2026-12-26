// A reading text, sentence by sentence: read aloud, translations on demand, tap a word to look it up.

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useCourse } from "../lib/course.tsx";
import type { Course, ReadingText } from "../lib/content.ts";
import { bestScores, useAttempts } from "../lib/activity.ts";
import { navigate } from "../lib/router.ts";
import { fold, tokenize } from "../lib/text.ts";
import { sequence, stop, useTts } from "../lib/tts.ts";
import { castVoices, type Gender } from "../lib/gender.ts";
import { Empty, LevelBadge, Sheet, Speak, TopBar } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import { WordHead, WordMeta } from "../ui/WordView.tsx";
import { KIND_LABEL } from "./Read.tsx";
import "./grammar-reading.css";

export type Lookup =
  | { kind: "gloss"; token: string; lemma: string; en: string }
  | { kind: "cards"; token: string; ids: string[] }
  | { kind: "name"; token: string }
  | { kind: "unknown"; token: string };

function lookup(course: Course, text: ReadingText, token: string): Lookup {
  const k = fold(course.course, token);
  const g = text.glossary.find((e) => fold(course.course, e.form) === k);
  if (g) return { kind: "gloss", token, lemma: g.lemma, en: g.en };
  const linked = (text.links[k] ?? []).filter((id) => course.byId.has(id));
  if (linked.length) return { kind: "cards", token, ids: linked };
  const indexed = course.formIndex.get(k);
  if (indexed?.length) return { kind: "cards", token, ids: indexed.slice(0, 3) };
  if (text.names.some((n) => fold(course.course, n) === k)) return { kind: "name", token };
  return { kind: "unknown", token };
}

/** Text with every word tappable; glossary words underlined. */
function Tappable({ course, text, value, selected, onTap }: { course: Course; text: ReadingText; value: string; selected: string | null; onTap: (token: string, key: string) => void; }) {
  const glossed = useMemo(() => new Set(text.glossary.map((g) => fold(course.course, g.form))), [course.course, text]);
  return (
    <>
      {tokenize(value).map((t, i) => {
        if (!t.word) return <Fragment key={i}>{t.text}</Fragment>;
        const key = `${value}#${i}`;
        return (
          <span
            key={i}
            className={"tap" + (glossed.has(fold(course.course, t.text)) ? " gloss" : "") + (selected === key ? " sel" : "")}
            onClick={(e) => {
              e.stopPropagation();
              onTap(t.text, key);
            }}
          >
            {t.text}
          </span>
        );
      })}
    </>
  );
}

export default function Passage({ id }: { id?: string }) {
  const course = useCourse();
  const c = course.course;
  const text = id ? course.textById.get(id) : undefined;
  const attempts = useAttempts(c);
  const tts = useTts(c);
  const [playing, setPlaying] = useState(-1);
  const [slow, setSlow] = useState(false);
  const [allEn, setAllEn] = useState(false);
  const [shown, setShown] = useState<Set<number>>(new Set());
  const [sel, setSel] = useState<{ key: string; look: Lookup } | null>(null);
  const refs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => () => stop(), []);
  useEffect(() => {
    if (playing >= 0) refs.current[playing]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [playing]);

  const speakers = useMemo(() => {
    const order: string[] = [];
    for (const s of text?.sentences ?? []) if (s.speaker && !order.includes(s.speaker)) order.push(s.speaker);
    return order;
  }, [text]);

  // Natural voices: the voice gender of each speaker (and of the narration), from all their lines.
  const [cast, setCast] = useState<Map<string | null, Gender>>(new Map());
  useEffect(() => {
    if (text) void castVoices(c, text.sentences).then(setCast);
  }, [c, text]);

  if (!text)
    return (
      <>
        <TopBar onBack />
        <Empty icon="read" title="Text not found" />
      </>
    );

  const voice = (speaker: string | null): "A" | "B" => (speaker && speakers.indexOf(speaker) % 2 === 1 ? "B" : "A");
  const rate = slow ? 0.75 : 1;
  const best = bestScores(attempts, "text").get(text.id);
  const canSpeak = tts === "ready";

  const readAll = () => {
    if (playing >= 0) {
      stop();
      setPlaying(-1);
      return;
    }
    void sequence(
      c,
      text.sentences.map((s) => ({ text: s.text, speaker: voice(s.speaker), gender: cast.get(s.speaker) ?? null })),
      { gapMs: 350, rate, onIndex: setPlaying },
    );
  };
  const tap = (token: string, key: string) => setSel({ key, look: lookup(course, text, token) });

  return (
    <>
      <TopBar title={text.title} onBack />
      <main className="page">
        <div className="stack" style={{ gap: 6 }}>
          <div className="row small muted">
            <LevelBadge level={text.level} />
            <span>
              {KIND_LABEL[text.kind]} · {course.tags[text.topic] ?? text.topic}
            </span>
            {best && <span>· best {Math.round(best.best * 100)} %</span>}
          </div>
          <h1 lang={c}>
            <Tappable course={course} text={text} value={text.title} selected={sel?.key ?? null} onTap={tap} />
          </h1>
          <div className="muted">{text.titleEn}</div>
        </div>
        <div className="chips">
          {canSpeak && (
            <button className={"chip" + (playing >= 0 ? " on" : "")} onClick={readAll}>
              <Icon name={playing >= 0 ? "stop" : "play"} size={16} /> {playing >= 0 ? "Stop" : "Read aloud"}
            </button>
          )}
          {canSpeak && (
            <button className={"chip" + (slow ? " on" : "")} onClick={() => setSlow(!slow)}>
              <Icon name="turtle" size={16} /> Slow
            </button>
          )}
          <button className={"chip" + (allEn ? " on" : "")} onClick={() => setAllEn(!allEn)}>
            <Icon name="translate" size={16} /> Translation
          </button>
        </div>
        <div className="card passage" lang={c}>
          {text.sentences.map((s, i) => {
            const en = allEn || shown.has(i);
            return (
              <Fragment key={i}>
                {s.para && i > 0 && <div className="para-gap" />}
                <div ref={(el) => void (refs.current[i] = el)} className={"sentence" + (playing === i ? " playing" : "")}>
                  <div className="body">
                    {s.speaker && <span className="speaker">{s.speaker}:</span>}
                    <Tappable course={course} text={text} value={s.text} selected={sel?.key ?? null} onTap={tap} />
                    {en && (
                      <div className="tr" lang="en">
                        {s.en}
                      </div>
                    )}
                  </div>
                  <div className="ctl">
                    {canSpeak && (
                      <Speak course={c} text={s.text} rate={rate} speaker={voice(s.speaker)} gender={cast.get(s.speaker) ?? null} />
                    )}
                    <button
                      className={"icon-btn" + (en ? " on" : "")}
                      aria-label="Translation"
                      onClick={() =>
                        setShown((prev) => {
                          const next = new Set(prev);
                          if (next.has(i)) next.delete(i);
                          else next.add(i);
                          return next;
                        })
                      }
                    >
                      <Icon name="translate" />
                    </button>
                  </div>
                </div>
              </Fragment>
            );
          })}
        </div>
        <p className="muted small center">Tap a word to look it up. Dotted words are explained for this text.</p>
        {text.questions.length > 0 && (
          <div className="footer-bar">
            <button className="btn primary" onClick={() => navigate(`/text/${encodeURIComponent(text.id)}/quiz`)}>
              <Icon name="test" /> Quiz · {text.questions.length} questions
            </button>
          </div>
        )}
      </main>
      {sel && (
        <Sheet onClose={() => setSel(null)}>
          <LookupView course={course} look={sel.look} />
        </Sheet>
      )}
    </>
  );
}

export function LookupView({ course, look }: { course: Course; look: Lookup }) {
  const c = course.course;
  const head = (
    <div className="row" style={{ gap: 6 }}>
      <span style={{ fontSize: "1.4rem", fontWeight: 700 }} lang={c}>
        {look.token}
      </span>
    </div>
  );
  switch (look.kind) {
    case "gloss":
      return (
        <div className="stack" style={{ gap: 8 }}>
          {head}
          <div className="row" style={{ gap: 6 }}>
            <span className="muted small">Dictionary form:</span>
            <span lang={c} style={{ fontWeight: 600 }}>
              {look.lemma}
            </span>
            <Speak course={c} text={look.lemma} />
          </div>
          <div style={{ fontSize: "1.1rem", fontWeight: 600 }}>{look.en}</div>
          <div className="note small">Explained for this text: not in your cards yet.</div>
        </div>
      );
    case "cards":
      return (
        <div className="stack" style={{ gap: 14 }}>
          {look.ids.map((wid, i) => {
            const w = course.byId.get(wid)!;
            return (
              <div key={wid} className="stack" style={{ gap: 8, borderTop: i ? "1px solid var(--border)" : undefined, paddingTop: i ? 12 : 0 }}>
                <WordMeta course={c} w={w} />
                <WordHead course={c} w={w} big={false} />
                <button className="btn sm outline" style={{ alignSelf: "flex-start" }} onClick={() => navigate(`/word/${encodeURIComponent(w.id)}`)}>
                  Open card <Icon name="chevron" size={16} />
                </button>
              </div>
            );
          })}
        </div>
      );
    case "name":
      return (
        <div className="stack" style={{ gap: 8 }}>
          {head}
          <div className="muted">A name (person or place).</div>
        </div>
      );
    default:
      return (
        <div className="stack" style={{ gap: 8 }}>
          {head}
          <div className="muted">Not in the course dictionary.</div>
        </div>
      );
  }
}
