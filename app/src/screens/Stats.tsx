// Statistics: streak and learning days (both courses), then cards, accuracy, forecast and tests for the current course.

import { useLiveQuery } from "dexie-react-hooks";
import { useCourse } from "../lib/course.tsx";
import { dayKey, db, endOfDay, startOfDay } from "../lib/db.ts";
import { levelProgress, useActivity, useAttempts, useStates } from "../lib/activity.ts";
import { status, STATUS_LABEL, State, type Status } from "../lib/srs.ts";
import { useSettings } from "../lib/settings.ts";
import { Bar, LevelBadge, Loading, Ring, TopBar } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import "./tests-stats.css";

const DAY = 86_400_000;
const WEEKS = 18;
const STATUS_COLOR: Record<Status, string> = {
  new: "var(--surface-3)",
  learning: "var(--hard)",
  mature: "var(--good)",
  known: "var(--easy)",
  suspended: "var(--muted)",
};
const ORDER: Status[] = ["mature", "known", "learning", "new", "suspended"];

export default function Stats() {
  const course = useCourse();
  const settings = useSettings();
  const activity = useActivity();
  const states = useStates(course.course);
  const attempts = useAttempts(course.course);
  const logs30 = useLiveQuery(() => db.logs.where("at").aboveOrEqual(startOfDay() - 29 * DAY).filter((l) => l.course === course.course).toArray(), [course.course]);
  if (!activity || !states || !attempts || !logs30) return <Loading />;

  const goal = settings.dailyGoal;
  // Heatmap: WEEKS columns of Monday..Sunday, ending with the current week.
  const today = startOfDay();
  const weekday = (new Date(today).getDay() + 6) % 7;
  const first = startOfDay(today - (weekday + (WEEKS - 1) * 7) * DAY + DAY / 2);
  const cells: { key: string; n: number; future: boolean }[] = [];
  for (let i = 0; i < WEEKS * 7; i++) {
    const t = startOfDay(first + i * DAY + DAY / 2);
    cells.push({ key: dayKey(t), n: activity.byDay.get(dayKey(t)) ?? 0, future: t > today });
  }
  const shade = (n: number) => (n <= 0 ? "" : n >= 2 * goal ? "l4" : n >= goal ? "l3" : n >= goal / 2 ? "l2" : "l1");
  let active30 = 0;
  for (let i = 0; i < 30; i++) if ((activity.byDay.get(dayKey(startOfDay(today - i * DAY + DAY / 2))) ?? 0) > 0) active30++;

  // Cards by status.
  const counts: Record<Status, number> = { new: 0, learning: 0, mature: 0, known: 0, suspended: 0 };
  for (const w of course.words) counts[status(states.get(w.id))]++;
  const totalWords = course.words.length;

  // Accuracy on review cards over 30 days.
  const reviewLogs = logs30.filter((l) => l.stateBefore === State.Review && !l.extra);
  const accuracy = reviewLogs.length ? reviewLogs.filter((l) => l.rating > 1).length / reviewLogs.length : null;

  // Due per day, next 14 days (today includes overdue).
  const due = Array(14).fill(0) as number[];
  for (const s of states.values()) {
    if (s.suspended || s.known || s.state === State.New || !course.byId.has(s.wordId)) continue;
    const d = s.due <= endOfDay() ? 0 : Math.floor((startOfDay(s.due) - today + DAY / 2) / DAY);
    if (d >= 0 && d < 14) due[d]++;
  }
  const maxDue = Math.max(1, ...due);

  const levels = levelProgress(course, states, attempts);
  const tests = attempts.filter((a) => a.kind === "test").slice(0, 5);

  return (
    <>
      <TopBar title="Statistics" onBack />
      <main className="page">
        <div className="card row" style={{ gap: 16 }}>
          <div style={{ color: activity.todayDone ? "var(--accent)" : "var(--muted)" }}>
            <Icon name="flame" size={40} filled={activity.todayDone} />
          </div>
          <div className="grow stat">
            <span className="n">
              {activity.streak} {activity.streak === 1 ? "day" : "days"}
            </span>
            <span className="l">Streak · longest {activity.longest}</span>
          </div>
          <Ring value={activity.today} max={goal} size={64}>
            {activity.today}/{goal}
          </Ring>
        </div>

        <div className="section-title">Learning days</div>
        <div className="card stack">
          <div className="heatmap" aria-label="Activity per day">
            {cells.map((c) => (
              <span key={c.key} className={(c.future ? "future " : "") + shade(c.n)} title={`${c.key}: ${c.n}`} />
            ))}
          </div>
          <div className="spread small muted">
            <span>{active30} of the last 30 days active</span>
            <span className="row" style={{ gap: 3 }}>
              less
              {["", "l1", "l2", "l3", "l4"].map((l) => (
                <span key={l} className="heatmap" style={{ display: "inline-block" }}>
                  <span className={l} style={{ display: "inline-block", width: 10, height: 10 }} />
                </span>
              ))}
              more
            </span>
          </div>
        </div>

        <div className="section-title">{course.name} words</div>
        <div className="card stack">
          <div className="stacked">
            {ORDER.filter((s) => counts[s]).map((s) => (
              <span key={s} style={{ width: `${(counts[s] / totalWords) * 100}%`, background: STATUS_COLOR[s] }} />
            ))}
          </div>
          <div className="legend">
            {ORDER.map((s) => (
              <span key={s}>
                <i style={{ background: STATUS_COLOR[s] }} />
                {STATUS_LABEL[s]} {counts[s]}
              </span>
            ))}
          </div>
        </div>

        <div className="grid2">
          <div className="card stat">
            <span className="n">{accuracy === null ? "–" : `${Math.round(accuracy * 100)} %`}</span>
            <span className="l">Remembered in reviews, last 30 days</span>
          </div>
          <div className="card stat">
            <span className="n">{logs30.filter((l) => !l.extra).length}</span>
            <span className="l">Cards studied, last 30 days</span>
          </div>
        </div>

        <div className="section-title">Due in the next 14 days</div>
        <div className="card">
          <div className="columns">
            {due.map((n, i) => {
              const d = new Date(today + i * DAY + DAY / 2);
              return (
                <div key={i} className={"col" + (i === 0 ? " today" : "")}>
                  <span className="v">{n || ""}</span>
                  <span className="b" style={{ height: `${(n / maxDue) * 80}%` }} />
                  <span className="d">{i === 0 ? "now" : d.toLocaleDateString(undefined, { weekday: "narrow" })}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="section-title">Vocabulary per level</div>
        <div className="card stack">
          {levels.map((p) => (
            <div key={p.level} className="stack" style={{ gap: 4 }}>
              <div className="spread small">
                <span className="row" style={{ gap: 6 }}>
                  <LevelBadge level={p.level} /> mastered or known
                </span>
                <span className="muted">
                  {p.words.mastered} / {p.words.total}
                </span>
              </div>
              <Bar value={p.words.mastered} max={p.words.total} color={`var(--${p.level.toLowerCase()})`} />
            </div>
          ))}
        </div>

        <div className="section-title">Mock tests</div>
        {tests.length === 0 ? (
          <p className="muted small" style={{ margin: "0 2px" }}>
            No tests taken yet.
          </p>
        ) : (
          <div className="list">
            {tests.map((a) => (
              <div key={a.id} className="list-item">
                {a.level && <LevelBadge level={a.level} />}
                <div className="main">
                  <div style={{ fontWeight: 600 }}>{Math.round(a.score * 100)} %</div>
                  <div className="sub">{new Date(a.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
