// Test page for Piper voices running on the device: download a voice, play course sentences with it, and see how long
// the phone takes to make each one. Compared side by side with the device's own voice.

import { useEffect, useMemo, useState } from "react";
import { useCourse } from "../lib/course.tsx";
import { loadVoice, PIPER_VOICES, play, removeVoice, stopAudio, storedVoices, synthesize, unlockAudio, wavSeconds } from "../lib/piper.ts";
import { stripStress } from "../lib/text.ts";
import { say } from "../lib/tts.ts";
import { TopBar } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";

type Result = { text: string; ms: number; seconds: number } | { text: string; error: string };

export default function VoiceTest() {
  const course = useCourse();
  const c = course.course;
  const voices = PIPER_VOICES[c];
  const [voice, setVoice] = useState(voices[0].id);
  const [have, setHave] = useState<string[]>([]);
  const [loading, setLoading] = useState<string | null>(null);
  const [loadMs, setLoadMs] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [stress, setStress] = useState(true);
  const [own, setOwn] = useState("");

  useEffect(() => setVoice(voices[0].id), [voices]);
  const refresh = () => void storedVoices().then(setHave).catch(() => setHave([]));
  useEffect(refresh, []);

  // A few words and example sentences of the course, and (Russian) the same sentence said by a woman and by a man.
  const samples = useMemo(() => {
    const words = course.words.filter((w) => w.level === "A1");
    const pick = (i: number) => words[(i * 97) % words.length];
    const out = [pick(1).stressed ?? pick(1).lemma, pick(2).stressed ?? pick(2).lemma];
    for (let i = 3; out.length < 7; i++) {
      const ex = pick(i).examples?.[0]?.text;
      if (ex) out.push(ex);
    }
    if (c === "ru") out.push("Вчера́ я была́ до́ма и уста́ла.", "Вчера́ я был до́ма и уста́л.", "Это мой за́мок.", "Дверь закры́та на замо́к.");
    return out;
  }, [course, c]);

  const ensure = async () => {
    if (loading) return false;
    const t = performance.now();
    setLoading("Loading the voice…");
    try {
      await loadVoice(voice, (loaded, total) => setLoading(total ? `Downloading the voice: ${Math.round((loaded / total) * 100)}% of ${Math.round(total / 1e6)} MB` : "Downloading the voice…"));
      setLoadMs(Math.round(performance.now() - t));
      refresh();
      return true;
    } catch (e) {
      setResults((r) => [{ text: "Loading " + voice, error: String((e as Error)?.message ?? e) }, ...r]);
      return false;
    } finally {
      setLoading(null);
    }
  };

  const speak = async (raw: string) => {
    unlockAudio(); // first, inside the tap
    const text = c === "ru" && stress ? raw : stripStress(raw);
    if (!(await ensure())) return;
    setBusy(raw);
    const t = performance.now();
    try {
      const wav = await synthesize(text);
      const ms = Math.round(performance.now() - t);
      setResults((r) => [{ text, ms, seconds: 0 }, ...r].slice(0, 12));
      const seconds = await wavSeconds(wav);
      setResults((r) => [{ text, ms, seconds }, ...r.slice(1)]);
      setBusy(null);
      play(wav).catch((e) => setResults((r) => [{ text: "Playing", error: String((e as Error)?.message ?? e) }, ...r].slice(0, 12)));
    } catch (e) {
      setResults((r) => [{ text, error: String((e as Error)?.message ?? e) }, ...r].slice(0, 12));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <TopBar onBack title="Natural voices (test)" />
      <main className="page">
        <div className="stack" style={{ gap: 14 }}>
          <p className="muted small">
            Piper voices run on this device: no server, and after one download they work offline. The audio plays like music: media volume, and the silent switch does not mute it. The first sentence after opening also loads the voice into memory.
          </p>

          <div className="list">
            {voices.map((v) => (
              <label key={v.id} className="list-item">
                <input type="radio" name="voice" checked={voice === v.id} onChange={() => setVoice(v.id)} />
                <span className="main">
                  {v.name} <span className="muted small">({v.gender})</span>
                </span>
                {have.includes(v.id) ? (
                  <button
                    className="btn ghost sm"
                    onClick={async (e) => {
                      e.preventDefault();
                      await removeVoice(v.id);
                      refresh();
                    }}
                  >
                    Delete
                  </button>
                ) : (
                  <span className="muted small">not downloaded</span>
                )}
              </label>
            ))}
          </div>

          {c === "ru" && (
            <label className="row small">
              <input type="checkbox" checked={stress} onChange={() => setStress(!stress)} /> Use the course's stress marks (за́мок / замо́к)
            </label>
          )}
          {loading && <div className="card soft small">{loading}</div>}
          {loadMs !== null && !loading && <div className="muted small">Voice ready after {(loadMs / 1000).toFixed(1)} s.</div>}

          <div className="list">
            {samples.map((s) => (
              <div key={s} className="list-item">
                <span className="main" lang={c}>
                  {s}
                </span>
                <button className="icon-btn" aria-label="Device voice" title="Device voice" onClick={() => void say(c, s)}>
                  <Icon name="speaker" />
                </button>
                <button className="btn primary sm" disabled={!!busy || !!loading} onClick={() => void speak(s)}>
                  {busy === s ? "…" : "Piper"}
                </button>
              </div>
            ))}
          </div>

          <div className="row">
            <input className="grow" lang={c} value={own} onChange={(e) => setOwn(e.target.value)} placeholder="Your own sentence" style={{ flex: 1, minWidth: 0 }} />
            <button className="btn primary sm" disabled={!own.trim() || !!busy || !!loading} onClick={() => void speak(own.trim())}>
              Piper
            </button>
            <button className="btn sm" onClick={stopAudio}>
              Stop
            </button>
          </div>

          {results.length > 0 && (
            <div className="card tight stack small" style={{ gap: 6 }}>
              <strong>Timings on this device</strong>
              {results.map((r, i) => (
                <div key={i} className="row spread" style={{ alignItems: "baseline" }}>
                  <span lang={c} style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {r.text}
                  </span>
                  <span className="muted" style={{ whiteSpace: "nowrap" }}>
                    {"error" in r ? <span style={{ color: "var(--again)" }}>{r.error}</span> : `${(r.ms / 1000).toFixed(2)} s for ${r.seconds ? r.seconds.toFixed(1) + " s" : "…"}`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </>
  );
}
