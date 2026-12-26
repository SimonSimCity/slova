// Learn tab: what is due, start a session, difficult words, tests and level.

import { useMemo } from "react";
import { useCourse } from "../lib/course.tsx";
import { useStates } from "../lib/activity.ts";
import { navigate } from "../lib/router.ts";
import { useSettings } from "../lib/settings.ts";
import { State } from "../lib/srs.ts";
import { Bar, HomeActions, LevelBadge, TopBar } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import { DifficultTile, PlanCard, usePlan } from "./home-parts.tsx";
import "./home-words.css";

export default function Learn() {
  const course = useCourse();
  const settings = useSettings();
  const cs = settings.courses[course.course];
  const p = usePlan(course);
  const states = useStates(course.course);
  const learning = useMemo(() => {
    let n = 0;
    for (const s of states?.values() ?? []) if ((s.state === State.Learning || s.state === State.Relearning) && !s.suspended && !s.known) n++;
    return n;
  }, [states]);
  return (
    <>
      <TopBar title="Learn" big actions={<HomeActions />} />
      <main className="page">
        <PlanCard course={course} />
        <div className="grid3">
          <div className="card tight stat">
            <span className="n">{p?.reviewsDue ?? "–"}</span>
            <span className="l">reviews due</span>
          </div>
          <div className="card tight stat">
            <span className="n">{learning}</span>
            <span className="l">in learning</span>
          </div>
          <div className="card tight stat">
            <span className="n">
              {p?.newDone ?? 0}
              <span className="muted" style={{ fontSize: "1rem", fontWeight: 600 }}>
                /{cs.newPerDay}
              </span>
            </span>
            <span className="l">new today</span>
          </div>
        </div>
        {p && p.newDone >= cs.newPerDay && cs.newPerDay > 0 && (
          <div className="card soft tight small">
            You've started all {cs.newPerDay} new words for today.{" "}
            <button className="btn ghost sm" style={{ padding: "0 4px", minHeight: 0 }} onClick={() => navigate("/study/extra")}>
              Take on 5 more
            </button>
          </div>
        )}
        <DifficultTile course={course} />
        <button className="card tight row" onClick={() => navigate("/tutor")}>
          <span className="tile-icon accent">
            <Icon name="chat" />
          </span>
          <span className="grow">
            <strong>Tutor</strong>
            <div className="muted small">Role-play a conversation with an AI and get corrections.</div>
          </span>
          <Icon name="chevron" />
        </button>
        <button className="card tight row" onClick={() => navigate("/tests")}>
          <span className="tile-icon accent">
            <Icon name="test" />
          </span>
          <span className="grow">
            <strong>Mock tests</strong>
            <div className="muted small">One per level, built like the official exams.</div>
          </span>
          <Icon name="chevron" />
        </button>
        <button className="card tight row" onClick={() => navigate("/levels")}>
          <span className="tile-icon accent">
            <Icon name="levels" />
          </span>
          <span className="grow">
            <strong>
              Your level <LevelBadge level={cs.level} />
            </strong>
            <div className="muted small">Words, grammar and reading progress per level.</div>
          </span>
          <Icon name="chevron" />
        </button>
        <div className="section-title">How it works</div>
        <div className="card soft small stack" style={{ gap: 6 }}>
          <p style={{ margin: 0 }}>
            New words are introduced first, then quizzed. Each card ends with a rating: <strong>Again</strong> if you didn't know it, <strong>Hard</strong> if it took effort,{" "}
            <strong>Good</strong> if you knew it, <strong>Easy</strong> if it was effortless.
          </p>
          <p style={{ margin: 0 }}>
            The scheduler (FSRS) uses your ratings to bring each word back just before you'd forget it. Rate honestly: an "Again" now saves you from losing the word later.
          </p>
          <p style={{ margin: 0 }} className="muted">
            Quizzes start with recognition (multiple choice, flashcards) and move to typing, gaps and word forms once you know a word well.
          </p>
          <Bar value={p ? p.reviewsDone : 0} max={Math.max(1, (p?.reviewsDone ?? 0) + (p?.reviews.length ?? 0))} thin />
          <span className="tiny muted">
            {p?.reviewsDone ?? 0} review{p?.reviewsDone === 1 ? "" : "s"} done today
          </span>
        </div>
      </main>
    </>
  );
}
