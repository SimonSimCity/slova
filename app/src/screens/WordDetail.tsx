// A word card: everything about the word, plus the learner's progress and flags.

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useCourse } from "../lib/course.tsx";
import { db, newState, setFlags } from "../lib/db.ts";
import { formatInterval, isDifficult, State, status, STATUS_LABEL } from "../lib/srs.ts";
import { Empty, Sheet, TopBar, toast } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import { WordBody, WordHead, WordMeta } from "../ui/WordView.tsx";
import "./home-words.css";
import { openTopic } from "./Words.tsx";

export default function WordDetail({ id }: { id?: string }) {
  const course = useCourse();
  const c = course.course;
  const w = id ? course.byId.get(id) : undefined;
  const state = useLiveQuery(() => (id ? db.states.get(id) : undefined), [id]);
  const [menu, setMenu] = useState(false);

  if (!w)
    return (
      <>
        <TopBar onBack />
        <main className="page">
          <Empty icon="words" title="Word not found">
            It may belong to the other course.
          </Empty>
        </main>
      </>
    );

  const st = status(state);
  const flag = async (f: Partial<{ favorite: boolean; known: boolean; suspended: boolean }>, msg?: string) => {
    await setFlags(c, w.id, f);
    setMenu(false);
    if (msg) toast(msg);
  };
  const reset = async () => {
    const s = state ?? newState(c, w.id);
    await db.states.put({ ...newState(c, w.id), favorite: s.favorite });
    setMenu(false);
    toast("Progress reset: the word counts as new again.");
  };

  return (
    <>
      <TopBar
        onBack
        actions={
          <>
            <button className={"icon-btn" + (state?.favorite ? " on" : "")} aria-label="Favourite" onClick={() => flag({ favorite: !state?.favorite })}>
              <Icon name="star" filled={state?.favorite} />
            </button>
            <button className="icon-btn" aria-label="More" onClick={() => setMenu(true)}>
              <Icon name="more" />
            </button>
          </>
        }
      />
      <main className="page">
        <WordMeta course={c} w={w}>
          <span>· rank {w.rank}</span>
          <span className="row" style={{ gap: 4 }}>
            · <span className={"status-dot " + st} /> {STATUS_LABEL[st]}
          </span>
        </WordMeta>
        <WordHead course={c} w={w} />
        <WordBody course={c} w={w} />
        {w.tags.length > 0 && (
          <div className="chips" style={{ flexWrap: "wrap" }}>
            {w.tags.map((t) => (
              <button key={t} className="chip" onClick={() => openTopic(c, t)}>
                {course.tags[t] ?? t}
              </button>
            ))}
          </div>
        )}
        <div className="section-title">Your progress</div>
        <div className="card">
          {!state || (state.reps === 0 && !state.introducedAt) ? (
            <div className="muted small">{state?.known ? "Marked as known: it won't be quizzed." : state?.suspended ? "Suspended: it won't be quizzed." : "Not studied yet. It comes up as a new word in a study session."}</div>
          ) : (
            <div className="progress-grid">
              <div>
                <div className="l">Status</div>
                <div className="v">
                  {STATUS_LABEL[st]}
                  {isDifficult(state) ? " · difficult" : ""}
                </div>
              </div>
              <div>
                <div className="l">Next review</div>
                <div className="v">{state.suspended || state.known ? "—" : state.state === State.New ? "with the new words" : state.due <= Date.now() ? "now" : "in " + formatInterval(state.due - Date.now())}</div>
              </div>
              <div>
                <div className="l">Reviews</div>
                <div className="v">{state.reps}</div>
              </div>
              <div>
                <div className="l">Forgotten</div>
                <div className="v">
                  {state.lapses} time{state.lapses === 1 ? "" : "s"}
                </div>
              </div>
              <div>
                <div className="l">Memory stability</div>
                <div className="v">{state.stability ? `${state.stability < 10 ? state.stability.toFixed(1) : Math.round(state.stability)} days` : "—"}</div>
              </div>
              <div>
                <div className="l">Last reviewed</div>
                <div className="v">{state.lastReview ? formatInterval(Date.now() - state.lastReview) + " ago" : "—"}</div>
              </div>
            </div>
          )}
        </div>
      </main>
      {menu && (
        <Sheet onClose={() => setMenu(false)}>
          <div className="list">
            {state?.known ? (
              <button className="list-item" onClick={() => flag({ known: false }, "The word will be quizzed again.")}>
                <Icon name="cards" /> <span className="main">Study this word again</span>
              </button>
            ) : (
              <button className="list-item" onClick={() => flag({ known: true }, "Marked as known.")}>
                <Icon name="check" /> <span className="main">I know this word: don't ask again</span>
              </button>
            )}
            {state?.suspended ? (
              <button className="list-item" onClick={() => flag({ suspended: false }, "Card resumed.")}>
                <Icon name="play" /> <span className="main">Resume this card</span>
              </button>
            ) : (
              <button className="list-item" onClick={() => flag({ suspended: true }, "Card suspended.")}>
                <Icon name="pause" /> <span className="main">Suspend this card</span>
              </button>
            )}
            {state && (state.reps > 0 || state.introducedAt) && (
              <button className="list-item danger" onClick={reset}>
                <Icon name="swap" /> <span className="main">Reset progress for this word</span>
              </button>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
