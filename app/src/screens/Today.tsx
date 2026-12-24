// Home: today's plan, streak and daily goal, word of the day, level progress.

import { useEffect, useMemo, useState } from "react";
import { useCourse } from "../lib/course.tsx";
import { display, LEVELS, rng, type Course } from "../lib/content.ts";
import { dayKey } from "../lib/db.ts";
import { levelProgress, useActivity, useAttempts, useStates } from "../lib/activity.ts";
import { navigate } from "../lib/router.ts";
import { getValue, setValue, useSettings } from "../lib/settings.ts";
import { Bar, HomeActions, LevelBadge, Ring, Speak, TopBar } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import { DifficultTile, PlanCard } from "./home-parts.tsx";
import "./home-words.css";

function greeting(h = new Date().getHours()) {
  if (h < 5) return "Good evening";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export default function Today() {
  const course = useCourse();
  const settings = useSettings();
  const activity = useActivity();
  const date = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  return (
    <>
      <TopBar title="Today" big actions={<HomeActions />} />
      <main className="page">
        <div className="date-line">
          {greeting()} · {date}
        </div>
        <PlanCard course={course} />
        <div className="grid2">
          <div className="card tight tile">
            <span className={"tile-icon" + (activity?.todayDone ? " lit" : "")}>
              <Icon name="flame" filled={activity?.todayDone} />
            </span>
            <div className="stat">
              <span className="n">{activity?.streak ?? 0}</span>
              <span className="l">day{activity?.streak === 1 ? "" : "s"} streak</span>
            </div>
          </div>
          <div className="card tight tile">
            <Ring value={activity?.today ?? 0} max={settings.dailyGoal} size={48}>
              {Math.min(99, Math.round(((activity?.today ?? 0) / settings.dailyGoal) * 100))}%
            </Ring>
            <div className="stat">
              <span className="n">
                {activity?.today ?? 0}
                <span className="muted" style={{ fontSize: "1rem", fontWeight: 600 }}>
                  {" "}
                  / {settings.dailyGoal}
                </span>
              </span>
              <span className="l">daily goal</span>
            </div>
          </div>
        </div>
        <WordOfTheDay course={course} />
        <LevelCard course={course} />
        <DifficultTile course={course} />
      </main>
    </>
  );
}

function WordOfTheDay({ course }: { course: Course }) {
  const { courses } = useSettings();
  const level = courses[course.course].level;
  const day = dayKey(Date.now());
  const word = useMemo(() => {
    const max = LEVELS.indexOf(level);
    const pool = course.words.filter((w) => LEVELS.indexOf(w.level) <= max);
    let seed = 0;
    for (const ch of `${course.course}:${day}`) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) | 0;
    return pool[Math.floor(rng(seed)() * pool.length)];
  }, [course, level, day]);
  const key = `wotd:${course.course}:${day}`;
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    void getValue(key, false).then(setRevealed);
  }, [key]);
  if (!word) return null;
  const open = () => {
    if (revealed) navigate(`/word/${encodeURIComponent(word.id)}`);
    else {
      setRevealed(true);
      void setValue(key, true);
    }
  };
  return (
    <>
      <div className="section-title">Word of the day</div>
      <div
        className="card wotd"
        role="button"
        tabIndex={0}
        onClick={open}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open())}
      >
        <div className="row" style={{ justifyContent: "center", gap: 4 }}>
          <span className="w" lang={course.course}>
            {display(course.course, word)}
          </span>
          <Speak course={course.course} text={display(course.course, word)} />
        </div>
        {revealed ? (
          <>
            <div className="t">{word.translations.slice(0, 3).join("; ")}</div>
            <div className="muted small">
              <LevelBadge level={word.level} /> Tap for details
            </div>
          </>
        ) : (
          <div className="muted small">Tap to see what it means</div>
        )}
      </div>
    </>
  );
}

function LevelCard({ course }: { course: Course }) {
  const { courses } = useSettings();
  const level = courses[course.course].level;
  const states = useStates(course.course);
  const attempts = useAttempts(course.course);
  const progress = useMemo(() => levelProgress(course, states, attempts), [course, states, attempts]);
  const mine = progress.find((p) => p.level === level)!;
  return (
    <button className="card" onClick={() => navigate("/levels")}>
      <div className="spread">
        <div className="row" style={{ gap: 8 }}>
          <LevelBadge level={level} />
          <strong>Your level</strong>
        </div>
        <span className="row muted small" style={{ gap: 2 }}>
          {Math.round(mine.overall * 100)}% <Icon name="chevron" size={18} />
        </span>
      </div>
      <div className="mini-levels">
        {progress.map((p) => (
          <div key={p.level}>
            <span className="tiny muted">
              {p.level} · {p.words.mastered}/{p.words.total} words
            </span>
            <Bar value={p.overall} color={`var(--${p.level.toLowerCase()})`} thin />
          </div>
        ))}
      </div>
    </button>
  );
}
