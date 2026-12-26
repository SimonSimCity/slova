// Tutor: choose a role-play scene, then talk. Corrections stand under the learner's own message, apart from the scene.

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useCourse } from "../lib/course.tsx";
import type { Gender } from "../lib/gender.ts";
import { deleteTurns, loadTurns, reply, saveTurns, scenesFor, type Line, type Scene, type Turn } from "../lib/roleplay.ts";
import { navigate } from "../lib/router.ts";
import { updateSettings, useSettings } from "../lib/settings.ts";
import { fold, tokenize } from "../lib/text.ts";
import { sequence, stop, useTts } from "../lib/tts.ts";
import { DEFAULT_MODEL, modelById, useTutor } from "../lib/tutor.ts";
import { Icon } from "../ui/Icon.tsx";
import { AnswerInput, Empty, Sheet, Speak, TopBar } from "../ui/kit.tsx";
import { LookupView, type Lookup } from "./Passage.tsx";
import "./tutor.css";

export default function Tutor({ id }: { id?: string }) {
  const course = useCourse();
  const { key } = useTutor();
  const { tutorGender } = useSettings();
  const scene = useMemo(() => scenesFor(course.course).find((s) => s.id === id), [course.course, id]);
  if (id && !scene)
    return (
      <>
        <TopBar onBack />
        <Empty icon="chat" title="Scene not found" />
      </>
    );
  if (scene && key && tutorGender) return <Chat key={course.course + scene.id} scene={scene} learner={tutorGender} />;
  return <Scenes />;
}

function Scenes() {
  const course = useCourse();
  const { key } = useTutor();
  const { tutorGender } = useSettings();
  const ready = key && tutorGender;
  return (
    <>
      <TopBar
        title="Tutor"
        onBack
        actions={
          <button className="icon-btn" aria-label="Tutor setup" onClick={() => navigate("/tutor-setup")}>
            <Icon name="settings" />
          </button>
        }
      />
      <main className="page">
        {!key && (
          <div className="card stack">
            <strong>Connect the tutor first</strong>
            <div className="small">It uses free AI models. You need a free account, and no payment.</div>
            <button className="btn primary" onClick={() => navigate("/tutor-setup")}>
              Set up
            </button>
          </div>
        )}
        <div className="card stack">
          <div>
            <strong>How should the tutor address you?</strong>
            <div className="muted small">Words about you change with it, for example in Russian and Romanian.</div>
          </div>
          <div className="segmented" style={{ alignSelf: "flex-start" }}>
            {(["f", "m"] as Gender[]).map((g) => (
              <button key={g} className={tutorGender === g ? "on" : ""} aria-pressed={tutorGender === g} onClick={() => updateSettings({ tutorGender: g })}>
                {g === "f" ? "As a woman" : "As a man"}
              </button>
            ))}
          </div>
        </div>
        <div className="section-title">Role-play in {course.name}</div>
        <div className="list">
          {scenesFor(course.course).map((s) => (
            <button key={s.id} className="list-item" disabled={!ready} style={ready ? undefined : { opacity: 0.5 }} onClick={() => navigate(`/tutor/${s.id}`)}>
              <span className="main">
                {s.title}
                <span className="sub" style={{ display: "block", whiteSpace: "normal" }}>
                  {s.goal}
                </span>
              </span>
              <Icon name="chevron" />
            </button>
          ))}
        </div>
        <p className="muted small center">The tutor is an AI and makes mistakes. If a correction looks odd, check the grammar lessons.</p>
      </main>
    </>
  );
}

function Chat({ scene, learner }: { scene: Scene; learner: Gender }) {
  const course = useCourse();
  const c = course.course;
  const s = useSettings();
  const canSpeak = useTts(c) === "ready";
  const [turns, setTurns] = useState<Turn[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [look, setLook] = useState<Lookup | null>(null);
  const [summary, setSummary] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    let live = true;
    void loadTurns(c, scene).then((t) => live && setTurns(t));
    return () => {
      live = false;
      request.current?.abort();
      stop();
    };
  }, [c, scene]);
  useEffect(() => {
    // To the page's end, so the newest line stands above the input bar.
    window.scrollTo(0, document.documentElement.scrollHeight);
  }, [turns, busy, error]);

  const person = (l: Line) => scene.cast.find((x) => x.id === l.who)!;
  const voice = (l: Line) => ({ speaker: (scene.cast.findIndex((x) => x.id === l.who) === 1 ? "B" : "A") as "A" | "B", gender: person(l).gender });

  const send = async (next: Turn[]) => {
    const ctl = new AbortController();
    request.current = ctl;
    setTurns(next);
    setBusy(true);
    setError(null);
    try {
      await saveTurns(c, scene, next);
      const done = await reply(c, s.courses[c].level, scene, learner, modelById(s.tutorModel)?.id ?? DEFAULT_MODEL, next, ctl.signal);
      if (ctl.signal.aborted) return;
      await saveTurns(c, scene, done);
      setTurns(done);
      const answer = done[done.length - 1];
      if (canSpeak && answer.by === "cast") void sequence(c, answer.lines.map((l) => ({ text: l.text, ...voice(l) })));
    } catch (e) {
      if (!ctl.signal.aborted) setError((e as Error).message);
    } finally {
      if (!ctl.signal.aborted) setBusy(false);
    }
  };
  const submit = () => {
    const text = draft.trim();
    if (!text || busy || !turns || waiting) return;
    setDraft("");
    stop();
    void send([...turns, { by: "learner", text }]);
  };
  const restart = async () => {
    request.current?.abort();
    stop();
    await deleteTurns(c, scene);
    setTurns(await loadTurns(c, scene));
    setSummary(false);
    setBusy(false);
    setError(null);
  };
  const tap = (token: string) => {
    const k = fold(c, token);
    const ids = course.formIndex.get(k)?.slice(0, 3);
    setLook(ids?.length ? { kind: "cards", token, ids } : scene.cast.some((x) => fold(c, x.name) === k) ? { kind: "name", token } : { kind: "unknown", token });
  };

  // The last message has no answer yet: an error, or the app was closed while waiting.
  const waiting = turns?.[turns.length - 1]?.by === "learner";
  const mine = (turns ?? []).filter((t) => t.by === "learner");
  return (
    <>
      <TopBar
        title={scene.title}
        onBack={() => navigate("/tutor", { replace: true })}
        actions={
          <button className="btn sm" disabled={!mine.length} onClick={() => setSummary(true)}>
            Finish
          </button>
        }
      />
      <main className="page full">
        <div className="muted small center">{scene.goal}</div>
        <div className="chat" aria-live="polite">
          {turns?.map((t, i) =>
            t.by === "learner" ? (
              <div key={i} className="mine">
                <div className="bubble" lang={c}>
                  {t.text}
                </div>
                {t.fix && s.tutorCorrections && <Fix course={c} fix={t.fix} why={t.why} />}
              </div>
            ) : (
              t.lines.map((l, j) => <Said key={`${i}.${j}`} line={l} name={person(l).name} voice={voice(l)} onTap={tap} />)
            ),
          )}
          {busy && <div className="muted small">Waiting for the answer… this can take a minute when the free models are busy.</div>}
          {waiting && !busy && (
            <div className="card soft stack">
              <div className="small" role="alert">
                {error ?? "This message has no answer yet."}
              </div>
              <button className="btn sm" onClick={() => void send(turns!)}>
                Try again
              </button>
            </div>
          )}
        </div>
        <div className="footer-bar chat-bar">
          <AnswerInput course={c} value={draft} onChange={setDraft} onSubmit={submit} disabled={busy || waiting || !turns} placeholder={`Answer in ${course.name}…`} autoFocus={false} />
          <button className="icon-btn send" aria-label="Send" disabled={busy || waiting || !draft.trim()} onClick={submit}>
            <Icon name="send" />
          </button>
        </div>
      </main>
      {look && (
        <Sheet onClose={() => setLook(null)}>
          <LookupView course={course} look={look} />
        </Sheet>
      )}
      {summary && (
        <Sheet onClose={() => setSummary(false)}>
          <div className="stack">
            <h2>{scene.title}</h2>
            <div>
              {mine.length} message{mine.length === 1 ? "" : "s"}, {mine.filter((t) => t.fix).length} with a correction.
            </div>
            {mine.map((t, i) => t.fix && (
              <div key={i} className="card soft">
                <div className="muted small" lang={c}>
                  {t.text}
                </div>
                <Fix course={c} fix={t.fix} why={t.why} />
              </div>
            ))}
            <label className="setting" style={{ padding: 0 }}>
              <span className="label">Show corrections during the scene</span>
              <input type="checkbox" className="switch" checked={s.tutorCorrections} onChange={() => updateSettings({ tutorCorrections: !s.tutorCorrections })} />
            </label>
            <div className="row">
              <button className="btn outline grow" onClick={() => void restart()}>
                Delete and start again
              </button>
              <button className="btn primary grow" onClick={() => navigate("/tutor", { replace: true })}>
                Other scenes
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </>
  );
}

function Fix({ course, fix, why }: { course: "ru" | "ro" | "tr"; fix: string; why?: string | null }) {
  return (
    <div className="fix">
      <div lang={course}>
        <Icon name="pen" size={14} /> {fix}
      </div>
      {why && <div className="muted">{why}</div>}
    </div>
  );
}

function Said({ line, name, voice, onTap }: { line: Line; name: string; voice: { speaker: "A" | "B"; gender: Gender }; onTap: (token: string) => void }) {
  const c = useCourse().course;
  const [en, setEn] = useState(false);
  return (
    <div className="said">
      <div className="speaker small">{name}</div>
      <div className="bubble">
        <div lang={c}>
          {tokenize(line.text).map((t, i) =>
            t.word ? (
              <span key={i} className="tap" onClick={() => onTap(t.text)}>
                {t.text}
              </span>
            ) : (
              <Fragment key={i}>{t.text}</Fragment>
            ),
          )}
        </div>
        {en && <div className="muted small">{line.en}</div>}
        <div className="row" style={{ gap: 2 }}>
          <Speak course={c} text={line.text} size={18} {...voice} />
          {line.en && (
            <button className={"icon-btn" + (en ? " on" : "")} style={{ width: 32, height: 32 }} aria-label="Translation" aria-pressed={en} onClick={() => setEn(!en)}>
              <Icon name="translate" size={18} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
