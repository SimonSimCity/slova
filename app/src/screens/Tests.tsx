// Mock tests: pick a level and the sections, see earlier results.

import { useState } from "react";
import { LANGUAGES } from "../../../content/languages/index.ts";
import { useCourse } from "../lib/course.tsx";
import { LEVELS, type Level, type LevelTest } from "../lib/content.ts";
import { useAttempts } from "../lib/activity.ts";
import { navigate } from "../lib/router.ts";
import { useSettings } from "../lib/settings.ts";
import { useCanListen, useListeningPause, useTts } from "../lib/tts.ts";
import { Empty, LevelBadge, TopBar } from "../ui/kit.tsx";
import "./tests-stats.css";

export const SECTIONS = ["grammar", "reading", "listening", "writing", "speaking"] as const;
export type SectionKey = (typeof SECTIONS)[number];
export const SECTION_LABEL: Record<SectionKey, string> = {
  grammar: "Vocabulary & grammar",
  reading: "Reading",
  listening: "Listening",
  writing: "Writing",
  speaking: "Speaking",
};

/** Rough time per section in minutes. */
export function sectionMinutes(t: LevelTest, s: SectionKey): number {
  switch (s) {
    case "grammar":
      return Math.round(t.grammar.length * 0.6);
    case "reading":
      return t.reading.length * 4;
    case "listening":
      return Math.round(t.listening.length * 1.3);
    case "writing":
      return t.writing.reduce((a, w) => a + w.minutes, 0);
    case "speaking":
      return Math.round(t.speaking.reduce((a, s) => a + s.seconds / 60 + 1.5, 0));
  }
}

export function sectionCount(t: LevelTest, s: SectionKey): number {
  if (s === "reading") return t.reading.length;
  return t[s].length;
}

export default function Tests() {
  const course = useCourse();
  const settings = useSettings();
  const [level, setLevel] = useState<Level>(settings.courses[course.course].level);
  const canListen = useCanListen(course.course);
  const tts = useTts(course.course);
  const paused = useListeningPause();
  const [picked, setPicked] = useState<Set<SectionKey>>(new Set(SECTIONS));
  const attempts = useAttempts(course.course);
  const test = course.tests.find((t) => t.level === level);
  const chosen = SECTIONS.filter((s) => picked.has(s) && (s !== "listening" || canListen) && test && sectionCount(test, s) > 0);
  const minutes = test ? chosen.reduce((a, s) => a + sectionMinutes(test, s), 0) : 0;
  const results = (attempts ?? []).filter((a) => a.kind === "test" && a.level === level).slice(0, 10);

  const toggle = (s: SectionKey) => {
    const next = new Set(picked);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    setPicked(next);
  };

  return (
    <>
      <TopBar title="Mock tests" onBack />
      <main className="page">
        <div className="segmented" style={{ alignSelf: "flex-start" }}>
          {LEVELS.map((l) => (
            <button key={l} className={l === level ? "on" : ""} onClick={() => setLevel(l)}>
              {l}
            </button>
          ))}
        </div>
        {!test ? (
          <Empty icon="test" title={`No ${level} test yet`} />
        ) : (
          <>
            <div className="list">
              {SECTIONS.map((s) => {
                const n = sectionCount(test, s);
                const off = n === 0 || (s === "listening" && !canListen);
                return (
                  <label key={s} className={"section-check" + (off ? " off" : "")}>
                    <input type="checkbox" checked={!off && picked.has(s)} disabled={off} onChange={() => toggle(s)} />
                    <span className="grow">
                      <span style={{ fontWeight: 600 }}>{SECTION_LABEL[s]}</span>
                      <span className="muted small" style={{ display: "block" }}>
                        {s === "listening" && !canListen
                          ? tts === "ready" && paused
                            ? "Listening is paused for now."
                            : `Needs a ${course.name} voice on this device.`
                          : `${n} ${s === "writing" || s === "speaking" ? (n === 1 ? "task" : "tasks") : s === "reading" ? (n === 1 ? "text" : "texts") : "items"} · about ${sectionMinutes(test, s)} min`}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            <button className="btn primary block" disabled={!chosen.length} onClick={() => navigate(`/test-run/${level}?sections=${chosen.join(",")}`)}>
              Start · about {minutes} min
            </button>
            <p className="muted tiny" style={{ margin: 0 }}>
              A practice test modelled on the official exams ({LANGUAGES[course.course].official.exams}). It is not an official test.
            </p>
          </>
        )}
        <div className="section-title">Earlier results · {level}</div>
        {results.length === 0 ? (
          <p className="muted small">No results yet.</p>
        ) : (
          <div className="list">
            {results.map((a) => (
              <div key={a.id} className="list-item">
                <LevelBadge level={level} />
                <div className="main">
                  <div style={{ fontWeight: 600 }}>{Math.round(a.score * 100)} %</div>
                  <div className="sub">{new Date(a.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</div>
                </div>
                <div className="mini-bars" title={Object.entries(a.detail ?? {}).map(([k, v]) => `${SECTION_LABEL[k as SectionKey] ?? k}: ${Math.round(v * 100)} %`).join("\n")}>
                  {SECTIONS.filter((s) => a.detail?.[s] !== undefined).map((s) => (
                    <span key={s} style={{ height: `${Math.max(8, (a.detail![s] ?? 0) * 100)}%` }} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
