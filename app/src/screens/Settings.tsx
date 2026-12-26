// Settings: courses, learning, speech, appearance, backup and reset, about.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCourse } from "../lib/course.tsx";
import { COURSES, LEVELS, type CourseId } from "../lib/content.ts";
import { exportBackup, importBackup, resetProgress, type Backup } from "../lib/db.ts";
import { MODES, MODE_LABEL, updateCourseSettings, updateSettings, useSettings, type Settings as S } from "../lib/settings.ts";
import { pauseListening, say, useListeningPause, useTts, voiceId, voiceLabel, voicesFor } from "../lib/tts.ts";
import { Sheet, TopBar, toast } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import { navigate } from "../lib/router.ts";
import { courseVoices, downloadNatural, PIPER_VOICES, removeNatural, useNatural, VOICE_MB } from "../lib/piper.ts";
import "./home-words.css";

const SAMPLE: Record<CourseId, string> = { ru: "Здра́вствуйте! Как у вас дела́?", ro: "Bună ziua! Ce mai faceți?", tr: "Merhaba! Nasılsınız?" };

function Row({ label, sub, children }: { label: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="setting">
      <div className="label">
        <div>{label}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

function Range({ value, min, max, step, onChange, format }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <div className="row" style={{ gap: 8 }}>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="value">{format ? format(value) : value}</span>
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map(([v, l]) => (
        <button key={v} className={v === value ? "on" : ""} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export default function Settings() {
  const s = useSettings();
  return (
    <>
      <TopBar title="Settings" onBack />
      <main className="page">
        <div className="section-title">Course</div>
        <div className="list settings-list">
          <Row label="Studying now">
            <Segmented value={s.course} options={COURSES.map((c) => [c.id, c.name] as [CourseId, string])} onChange={(course) => updateSettings({ course })} />
          </Row>
        </div>
        {COURSES.map((c) => (
          <CourseBlock key={c.id} course={c.id} name={c.name} />
        ))}

        <div className="section-title">Learning</div>
        <div className="list settings-list">
          <Row label="Daily goal" sub="Cards and exercises per day, for the streak ring">
            <Range value={s.dailyGoal} min={5} max={200} step={5} onChange={(dailyGoal) => updateSettings({ dailyGoal })} />
          </Row>
          <Row label="Target retention" sub="How likely you should still know a word when it comes back. Higher means more reviews.">
            <Range value={s.retention} min={0.8} max={0.97} step={0.01} onChange={(retention) => updateSettings({ retention })} format={(v) => Math.round(v * 100) + "%"} />
          </Row>
          <Row label="Flashcard direction">
            <Segmented<S["direction"]>
              value={s.direction}
              options={[
                ["toEn", "→ English"],
                ["fromEn", "English →"],
                ["both", "Both"],
              ]}
              onChange={(direction) => updateSettings({ direction })}
            />
          </Row>
          <div>
            <div className="setting" style={{ paddingBottom: 0 }}>
              <div className="label">
                <div>Quiz types</div>
                <div className="sub">At least one stays on.</div>
              </div>
            </div>
            <div className="mode-checks">
              {MODES.map((m) => {
                const on = s.modes[m];
                const last = on && MODES.filter((x) => s.modes[x]).length === 1;
                return (
                  <label key={m} className={on ? "on" : ""}>
                    <input type="checkbox" checked={on} disabled={last} onChange={() => updateSettings({ modes: { ...s.modes, [m]: !on } })} />
                    {on && <Icon name="check" size={16} />}
                    {MODE_LABEL[m]}
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        <SpeechSection />

        <div className="section-title">Tutor</div>
        <div className="list settings-list">
          <button className="list-item" onClick={() => navigate("#/tutor-setup")}>
            <span className="main">Set up the AI tutor</span>
            <Icon name="chevron" />
          </button>
        </div>

        <div className="section-title">Appearance</div>
        <div className="list settings-list">
          <Row label="Theme">
            <Segmented<S["theme"]>
              value={s.theme}
              options={[
                ["system", "System"],
                ["light", "Light"],
                ["dark", "Dark"],
              ]}
              onChange={(theme) => updateSettings({ theme })}
            />
          </Row>
        </div>

        <DataSection />
        <About />
      </main>
    </>
  );
}

function CourseBlock({ course, name }: { course: CourseId; name: string }) {
  const cs = useSettings().courses[course];
  return (
    <div className="list settings-list">
      <Row label={<strong>{name}</strong>} sub="Your level: new words come from this level first">
        <Segmented value={cs.level} options={LEVELS.map((l) => [l, l] as [typeof l, string])} onChange={(level) => updateCourseSettings(course, { level })} />
      </Row>
      <Row label="New words per day">
        <Range value={cs.newPerDay} min={0} max={50} step={1} onChange={(newPerDay) => updateCourseSettings(course, { newPerDay })} />
      </Row>
      <Row label="Reviews per day" sub="Maximum; due cards beyond it wait for the next day">
        <Range value={cs.reviewsPerDay} min={20} max={1000} step={20} onChange={(reviewsPerDay) => updateCourseSettings(course, { reviewsPerDay })} />
      </Row>
    </div>
  );
}

function SpeechSection() {
  const s = useSettings();
  const paused = useListeningPause();
  return (
    <>
      <div className="section-title">Speech</div>
      <div className="list settings-list">
        <Row label="Read words and sentences aloud">
          <input type="checkbox" className="switch" checked={s.speech} onChange={() => updateSettings({ speech: !s.speech })} />
        </Row>
        <Row label="Speed">
          <Range value={s.speechRate} min={0.5} max={1.5} step={0.05} onChange={(speechRate) => updateSettings({ speechRate })} format={(v) => v.toFixed(2).replace(/0$/, "") + "×"} />
        </Row>
        {COURSES.map((c) => (
          <NaturalRow key={c.id} course={c.id} name={c.name} />
        ))}
        <button className="list-item" onClick={() => navigate("#/voice-test")}>
          <span className="main">Compare voices</span>
          <Icon name="chevron" />
        </button>
        {COURSES.map((c) => (
          <VoiceRow key={c.id} course={c.id} name={c.name} />
        ))}
        {paused > 0 && (
          <Row label="Listening tasks paused" sub={`Until ${new Date(paused).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}>
            <button className="btn sm" onClick={() => pauseListening(0)}>
              Resume
            </button>
          </Row>
        )}
      </div>
    </>
  );
}

/** A course's natural (Piper) voices: download, progress, delete; Turkish has a choice of voice. */
function NaturalRow({ course, name }: { course: CourseId; name: string }) {
  const s = useSettings();
  const n = useNatural(course);
  const [error, setError] = useState<string | null>(null);
  const list = PIPER_VOICES[course];
  const v = courseVoices(course);
  const names = [v.f, v.m].filter(Boolean).map((id) => list.find((x) => x.id === id)?.name).join(" and ");
  const count = v.f ? 2 : 1;
  const get = () => {
    setError(null);
    downloadNatural(course).catch((e) => setError(String((e as Error)?.message ?? e)));
  };
  const sub =
    n.state === "downloading"
      ? `Downloading… ${Math.round(n.progress * 100)}%`
      : n.state === "ready"
        ? `${names} · on this device`
        : `${names} · ${count * VOICE_MB} MB · also plays on silent`;
  return (
    <Row label={`Natural ${name} voice${count > 1 ? "s" : ""}`} sub={error ? <span style={{ color: "var(--again)" }}>{error}</span> : sub}>
      <div className="row" style={{ gap: 6 }}>
        {course !== "ru" && list.length > 1 && n.state !== "downloading" && (
          <select value={v.m} onChange={(e) => updateSettings({ naturalVoices: { ...s.naturalVoices, [course]: e.target.value } })} style={{ maxWidth: 120 }}>
            {list.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
        {n.state === "missing" && (
          <button className="btn primary sm" onClick={get}>
            Download
          </button>
        )}
        {n.state === "ready" && (
          <button className="btn sm" onClick={() => void removeNatural(course)}>
            Delete
          </button>
        )}
      </div>
    </Row>
  );
}

function VoiceRow({ course, name }: { course: CourseId; name: string }) {
  const s = useSettings();
  const status = useTts(course);
  const voices = status === "ready" ? voicesFor(course) : [];
  // Stored as voiceURI; earlier versions stored the name.
  const chosen = voices.find((v) => voiceId(v) === s.voices[course]) ?? voices.find((v) => v.name === s.voices[course]);
  if (status === "unavailable") return <Row label={`${name} voice`} sub="This browser has no text-to-speech." />;
  if (status === "missing")
    return (
      <Row
        label={`${name} voice`}
        sub={
          <>
            No {name} voice installed. iPhone/iPad: Settings → Accessibility → Spoken Content → Voices → {name}. Android: Settings → Text-to-speech (Google), install {name}. Computer: add a {name} voice in the system's speech settings, then reload.
          </>
        }
      />
    );
  return (
    <Row label={`${name} voice`}>
      <div className="row" style={{ gap: 6 }}>
        <select value={chosen ? voiceId(chosen) : ""} onChange={(e) => updateSettings({ voices: { ...s.voices, [course]: e.target.value || null } })} style={{ maxWidth: 170 }}>
          <option value="">Automatic</option>
          {voices.map((v) => (
            <option key={voiceId(v)} value={voiceId(v)}>
              {voiceLabel(v, voices)}
            </option>
          ))}
        </select>
        <button className="icon-btn" aria-label={`Test ${name} voice`} onClick={() => say(course, SAMPLE[course])}>
          <Icon name="speaker" />
        </button>
      </div>
    </Row>
  );
}

function DataSection() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted);
  }, []);

  const doExport = async () => {
    const b = await exportBackup();
    const name = `slova-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([JSON.stringify(b)], { type: "application/json" });
    const file = new File([blob], name, { type: "application/json" });
    const mobile = matchMedia("(pointer: coarse)").matches;
    if (mobile && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Slova & Cuvinte backup" });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Backup saved.");
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const b = JSON.parse(await f.text()) as Backup;
      if (b.format !== "slova-backup") throw new Error("This file is not a backup of this app.");
      setPending(b);
    } catch (e) {
      toast(e instanceof SyntaxError ? "This file is not a valid backup." : (e as Error).message);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const apply = async (mode: "merge" | "replace") => {
    if (!pending) return;
    if (mode === "replace" && !confirm("Replace all progress and settings on this device with the backup?")) return;
    try {
      await importBackup(pending, mode);
      setPending(null);
      if (mode === "replace") location.reload();
      else toast("Backup merged.");
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <>
      <div className="section-title">Data</div>
      <div className="list settings-list">
        <Row label="Export backup" sub="Your progress lives only on this device. Save a backup to move it or keep it safe.">
          <button className="btn sm" onClick={doExport}>
            <Icon name="download" /> Export
          </button>
        </Row>
        <Row label="Import backup">
          <button className="btn sm" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" /> Import
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        </Row>
        {persisted !== null && (
          <Row label="Storage" sub={persisted ? "The browser keeps this app's data even when space runs low." : "The browser may clear this app's data when space runs low. Installing the app to the home screen helps."}>
            {!persisted && (
              <button className="btn sm" onClick={() => navigator.storage.persist().then(setPersisted)}>
                Keep data
              </button>
            )}
          </Row>
        )}
        <Row label={<span className="danger">Reset progress</span>} sub="Deletes all card progress, reviews, lesson and test results for all courses. Settings stay.">
          <button className="btn sm danger" onClick={() => setResetOpen(true)}>
            Reset
          </button>
        </Row>
      </div>
      {pending && (
        <Sheet onClose={() => setPending(null)}>
          <div className="stack">
            <h2>Import backup</h2>
            <div className="muted small">From {new Date(pending.createdAt).toLocaleString()}</div>
            <div className="card soft small">
              {pending.states.length} cards · {pending.logs.length} reviews · {pending.attempts.length} lessons, texts and tests
            </div>
            <p className="small">
              <strong>Merge</strong> keeps what's here and adds the backup; for each card the more recently reviewed state wins. <strong>Replace</strong> deletes everything here first, including settings.
            </p>
            <div className="row">
              <button className="btn outline grow" onClick={() => apply("replace")}>
                Replace
              </button>
              <button className="btn primary grow" onClick={() => apply("merge")}>
                Merge
              </button>
            </div>
          </div>
        </Sheet>
      )}
      {resetOpen && <ResetSheet onClose={() => setResetOpen(false)} />}
    </>
  );
}

function ResetSheet({ onClose }: { onClose: () => void }) {
  const [ok, setOk] = useState(false);
  return (
    <Sheet onClose={onClose}>
      <div className="stack">
        <h2>Reset progress?</h2>
        <p className="small">All words become new again, and lesson, text and test results are deleted, for all courses. This can't be undone. Export a backup first if you might want it back.</p>
        <label className="row small" style={{ cursor: "pointer" }}>
          <input type="checkbox" checked={ok} onChange={() => setOk(!ok)} /> I understand
        </label>
        <div className="row">
          <button className="btn outline grow" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn danger grow"
            disabled={!ok}
            onClick={async () => {
              await resetProgress();
              onClose();
              toast("Progress reset.");
            }}
          >
            Reset progress
          </button>
        </div>
      </div>
    </Sheet>
  );
}

function About() {
  const course = useCourse();
  return (
    <>
      <div className="section-title">About</div>
      <div className="card small stack" style={{ gap: 6 }}>
        <div>
          <strong>Slova & Cuvinte</strong>: {COURSES.map((c) => c.name).join(", ").replace(/, ([^,]*)$/, " and $1")} for English speakers, A1 to B1.
        </div>
        <div className="muted">
          {course.name}: {course.words.length.toLocaleString("en")} words, {course.lessons.length} grammar lessons, {course.texts.length} reading texts, {course.tests.length} mock tests.
        </div>
        <div className="muted">Word lists, forms and example sentences come from open data; explanations, lessons, texts and tests were written with AI help and may contain mistakes.</div>
        <div>
          <div style={{ fontWeight: 650, marginTop: 4 }}>Sources and licences</div>
          <ul style={{ margin: "4px 0", paddingLeft: "1.2em" }}>
            {course.sources.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
        <div className="muted">For personal use.</div>
      </div>
    </>
  );
}
