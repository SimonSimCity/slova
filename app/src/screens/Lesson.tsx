// A grammar lesson: explanation sections with tables and examples, a summary, and the way into practice.

import { useCourse } from "../lib/course.tsx";
import { bestScores, useAttempts } from "../lib/activity.ts";
import { navigate } from "../lib/router.ts";
import { Empty, Inline, LevelBadge, RichText, Speak, TopBar } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import "./grammar-reading.css";

/** Number of items a practice round of a lesson has: its exercises plus three per drill. */
export const practiceSize = (exercises: number, drills: number) => exercises + drills * 3;

export default function Lesson({ id }: { id?: string }) {
  const course = useCourse();
  const attempts = useAttempts(course.course);
  const lesson = id ? course.lessonById.get(id) : undefined;
  if (!lesson)
    return (
      <>
        <TopBar onBack />
        <Empty icon="grammar" title="Lesson not found" />
      </>
    );
  const c = course.course;
  const best = bestScores(attempts, "lesson").get(lesson.id);

  return (
    <>
      <TopBar title={lesson.title} onBack />
      <main className="page full">
        <div className="stack" style={{ gap: 6 }}>
          <div className="row small muted">
            <LevelBadge level={lesson.level} />
            {best ? (
              <span>
                Best {Math.round(best.best * 100)} % · {best.count} round{best.count === 1 ? "" : "s"}
              </span>
            ) : (
              <span>Not practised yet</span>
            )}
          </div>
          <h1>{lesson.title}</h1>
          <p className="muted" style={{ margin: 0 }}>
            <Inline text={lesson.goal} />
          </p>
        </div>
        {lesson.sections.map((s, i) => (
          <section key={i} className="card stack" style={{ gap: 8 }}>
            <h2>{s.heading}</h2>
            <RichText text={s.body} />
            {s.table && (
              <div className="table-wrap">
                <table className="lesson-table" lang={c}>
                  {s.table.caption && <caption>{s.table.caption}</caption>}
                  <thead>
                    <tr>
                      {s.table.head.map((h, j) => (
                        <th key={j}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.table.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((cell, k) => (
                          <td key={k}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {s.examples.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                {s.examples.map((ex, j) => (
                  <div className="example" key={j}>
                    <Speak course={c} text={ex.text} />
                    <div className="grow">
                      <div className="t" lang={c}>
                        {ex.text}
                      </div>
                      <div className="e">{ex.en}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
        {lesson.summary.length > 0 && (
          <section className="card soft stack" style={{ gap: 6 }}>
            <h3>In short</h3>
            <ul className="prose" style={{ margin: 0, paddingLeft: "1.2em" }}>
              {lesson.summary.map((p, i) => (
                <li key={i}>
                  <Inline text={p} />
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="footer-bar">
          <button className="btn primary" onClick={() => navigate(`/lesson/${encodeURIComponent(lesson.id)}/practice`)}>
            <Icon name="pen" /> Practise · {practiceSize(lesson.exercises.length, lesson.drills.length)} items
          </button>
        </div>
      </main>
    </>
  );
}
