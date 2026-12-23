// Grammar tab: the course's lessons in syllabus order, with the learner's best result per lesson.

import { useState } from "react";
import { useCourse } from "../lib/course.tsx";
import { LEVELS, type Level } from "../lib/content.ts";
import { bestScores, LESSON_PASS, useAttempts } from "../lib/activity.ts";
import { navigate } from "../lib/router.ts";
import { useSettings } from "../lib/settings.ts";
import { Bar, HomeActions, LevelBadge, Ring, TopBar } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import "./grammar-reading.css";

/** Level chips shared by the grammar and reading lists. */
export function LevelChips({ value, onChange }: { value: Level | "all"; onChange: (l: Level | "all") => void }) {
  return (
    <div className="chips">
      {(["all", ...LEVELS] as const).map((l) => (
        <button key={l} className={"chip" + (value === l ? " on" : "")} onClick={() => onChange(l)}>
          {l === "all" ? "All" : l}
        </button>
      ))}
    </div>
  );
}

/** New / best % ring / check, for a lesson or text. */
export function ScoreStatus({ best, pass }: { best: number | undefined; pass: number }) {
  return (
    <div className="lesson-status">
      {best === undefined ? (
        <span className="new">New</span>
      ) : best >= pass ? (
        <span className="done" title={`${Math.round(best * 100)} %`}>
          <Icon name="check" />
        </span>
      ) : (
        <Ring value={best} max={1} size={38}>
          {Math.round(best * 100)}
        </Ring>
      )}
    </div>
  );
}

export default function Grammar() {
  const course = useCourse();
  const settings = useSettings();
  const attempts = useAttempts(course.course);
  const [level, setLevel] = useState<Level | "all">(settings.courses[course.course].level);
  const best = bestScores(attempts, "lesson");
  const passed = course.lessons.filter((l) => (best.get(l.id)?.best ?? 0) >= LESSON_PASS).length;
  const levels = level === "all" ? LEVELS : [level];

  return (
    <>
      <TopBar title="Grammar" big actions={<HomeActions />} />
      <main className="page">
        <div className="card tight stack" style={{ gap: 8 }}>
          <div className="spread small">
            <span style={{ fontWeight: 650 }}>
              {passed} of {course.lessons.length} lessons passed
            </span>
            <span className="muted">{Math.round((passed / Math.max(1, course.lessons.length)) * 100)} %</span>
          </div>
          <Bar value={passed} max={course.lessons.length} />
        </div>
        <button className="card tight" onClick={() => navigate("/tests")}>
          <div className="row">
            <span className="kind-icon">
              <Icon name="test" />
            </span>
            <div className="grow">
              <div style={{ fontWeight: 650 }}>Mock tests</div>
              <div className="muted small">One test per level, built like the official exams</div>
            </div>
            <Icon name="chevron" />
          </div>
        </button>
        <LevelChips value={level} onChange={setLevel} />
        {levels.map((lv) => {
          const lessons = course.lessons.filter((l) => l.level === lv);
          if (!lessons.length) return null;
          return (
            <section key={lv} className="stack">
              <div className="section-title">
                {lv} · {lessons.filter((l) => (best.get(l.id)?.best ?? 0) >= LESSON_PASS).length}/{lessons.length}
              </div>
              <div className="list">
                {lessons.map((l) => (
                  <button key={l.id} className="list-item" onClick={() => navigate(`/lesson/${encodeURIComponent(l.id)}`)}>
                    <div className="main">
                      <div className="row" style={{ gap: 8 }}>
                        <LevelBadge level={l.level} />
                        <span style={{ fontWeight: 600 }}>{l.title}</span>
                      </div>
                      <div className="sub">{l.goal.replace(/\*+/g, "")}</div>
                    </div>
                    <ScoreStatus best={best.get(l.id)?.best} pass={LESSON_PASS} />
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </main>
    </>
  );
}
