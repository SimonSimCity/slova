// Level overview: words, lessons and texts per level; switch the level the course introduces new words from.

import { useCourse } from "../lib/course.tsx";
import { LEVELS, type Level } from "../lib/content.ts";
import { levelProgress, useAttempts, useStates } from "../lib/activity.ts";
import { navigate } from "../lib/router.ts";
import { updateCourseSettings, useSettings } from "../lib/settings.ts";
import { Bar, LevelBadge, Loading, TopBar } from "../ui/kit.tsx";
import "./tests-stats.css";

const NAMES: Record<Level, string> = { A1: "Beginner", A2: "Elementary", B1: "Intermediate" };
const RECOMMEND = 0.8;

export default function Levels() {
  const course = useCourse();
  const settings = useSettings();
  const states = useStates(course.course);
  const attempts = useAttempts(course.course);
  const current = settings.courses[course.course].level;
  if (!states || !attempts) return <Loading />;
  const progress = levelProgress(course, states, attempts);
  const cur = progress.find((p) => p.level === current)!;
  const nextLevel = LEVELS[LEVELS.indexOf(current) + 1];
  const ready = nextLevel && cur.overall >= RECOMMEND;

  return (
    <>
      <TopBar title="Levels" onBack />
      <main className="page">
        <p className="muted small" style={{ margin: 0 }}>
          New words come from your current level first. Every level stays open: switch whenever you like.
        </p>
        {ready && (
          <div className="card accent stack" style={{ gap: 8 }}>
            <div style={{ fontWeight: 700 }}>Ready for {nextLevel}?</div>
            <div className="small muted">You've done {Math.round(cur.overall * 100)} % of {current}.</div>
            <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => updateCourseSettings(course.course, { level: nextLevel })}>
              Switch to {nextLevel}
            </button>
          </div>
        )}
        {progress.map((p) => {
          const isCurrent = p.level === current;
          return (
            <div key={p.level} className={"card level-card stack" + (isCurrent ? " current" : "")} style={{ gap: 12 }}>
              <div className="spread">
                <div className="row">
                  <LevelBadge level={p.level} />
                  <h2>{NAMES[p.level]}</h2>
                  {isCurrent && <span className="small" style={{ color: "var(--accent)", fontWeight: 650 }}>Current</span>}
                </div>
                <div style={{ fontSize: "1.4rem", fontWeight: 750 }}>{Math.round(p.overall * 100)} %</div>
              </div>
              <Row label="Words mastered or known" value={p.words.mastered} max={p.words.total} color={`var(--${p.level.toLowerCase()})`} />
              <Row label="Lessons passed" value={p.lessons.passed} max={p.lessons.total} color={`var(--${p.level.toLowerCase()})`} />
              <Row label="Texts understood" value={p.texts.understood} max={p.texts.total} color={`var(--${p.level.toLowerCase()})`} />
              <div className="row">
                {!isCurrent && (
                  <button className="btn sm outline" onClick={() => updateCourseSettings(course.course, { level: p.level })}>
                    Switch to {p.level}
                  </button>
                )}
                <button className="btn sm outline" onClick={() => navigate("/tests")}>
                  Mock test
                </button>
              </div>
            </div>
          );
        })}
      </main>
    </>
  );
}

function Row({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="spread small">
        <span>{label}</span>
        <span className="muted">
          {value} / {max}
        </span>
      </div>
      <Bar value={value} max={max} color={color} />
    </div>
  );
}
