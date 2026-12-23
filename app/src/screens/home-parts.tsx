// Pieces shared by the Today and Learn screens: the daily plan and the difficult-words tile.

import { useEffect, useState } from "react";
import type { Course } from "../lib/content.ts";
import { useStates } from "../lib/activity.ts";
import { navigate } from "../lib/router.ts";
import { useSettings } from "../lib/settings.ts";
import { isDifficult, plan, type Plan } from "../lib/srs.ts";
import { Icon } from "../ui/Icon.tsx";
import "./home-words.css";

/** Today's plan for the course, recomputed whenever card states or the course settings change. */
export function usePlan(course: Course): Plan | null {
  const states = useStates(course.course);
  const settings = useSettings();
  const cs = settings.courses[course.course];
  const [p, setP] = useState<Plan | null>(null);
  useEffect(() => {
    let live = true;
    void plan(course).then((x) => live && setP(x));
    return () => {
      live = false;
    };
  }, [course, states, cs.newPerDay, cs.reviewsPerDay, cs.level]);
  return p;
}

export function planCounts(p: Plan) {
  return { reviews: p.learning.length + p.reviews.length, fresh: p.newWords.length };
}

/** The accent card with today's work and the start button. */
export function PlanCard({ course }: { course: Course }) {
  const p = usePlan(course);
  if (!p) return <div className="card accent plan-card" style={{ minHeight: 132 }} />;
  const { reviews, fresh } = planCounts(p);
  const empty = reviews + fresh === 0;
  return (
    <div className="card accent plan-card stack">
      <div className="small muted" style={{ fontWeight: 650, textTransform: "uppercase", letterSpacing: "0.06em" }}>
        Today · {course.name}
      </div>
      {empty ? (
        <>
          <h2>All done for today</h2>
          <div className="muted small">Want more? Take on a few extra words.</div>
          <button className="btn plan-btn" onClick={() => navigate("/study/extra")}>
            Keep going
          </button>
        </>
      ) : (
        <>
          <h2>
            {reviews} review{reviews === 1 ? "" : "s"} · {fresh} new word{fresh === 1 ? "" : "s"}
          </h2>
          <button className="btn plan-btn" onClick={() => navigate("/study/normal")}>
            <Icon name="play" /> Start
          </button>
        </>
      )}
    </div>
  );
}

/** Number of difficult cards in the course (live). */
export function useDifficultCount(course: Course): number {
  const states = useStates(course.course);
  if (!states) return 0;
  let n = 0;
  for (const s of states.values()) if (isDifficult(s) && course.byId.has(s.wordId)) n++;
  return n;
}

export function DifficultTile({ course }: { course: Course }) {
  const n = useDifficultCount(course);
  if (!n) return null;
  return (
    <button className="card tight row" onClick={() => navigate("/study/difficult")}>
      <span className="tile-icon hard">
        <Icon name="bolt" />
      </span>
      <span className="grow">
        <strong>Difficult words ({n})</strong>
        <div className="muted small">Words you keep forgetting. Practising them doesn't change their schedule.</div>
      </span>
      <Icon name="chevron" />
    </button>
  );
}
