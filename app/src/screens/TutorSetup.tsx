// Tutor setup: sign in to OpenRouter, choose a free model, test it, share the setup (without the key).

import { useEffect, useState } from "react";
import { useCourse } from "../lib/course.tsx";
import { navigate, useRoute } from "../lib/router.ts";
import { updateSettings, useSettings } from "../lib/settings.ts";
import { availableModels, chat, DEFAULT_MODEL, keyInfo, KEYS_URL, modelById, MODELS, PRIVACY_URL, signIn, signOut, saveOwnKey, useTutor, type KeyInfo } from "../lib/tutor.ts";
import { Icon } from "../ui/Icon.tsx";
import { TopBar, toast } from "../ui/kit.tsx";
import "./home-words.css";

const message = (e: unknown) => (e as Error)?.message ?? String(e);

export default function TutorSetup() {
  const { key } = useTutor();
  return (
    <>
      <TopBar title="Tutor" onBack />
      <main className="page">
        <SharedSetup />
        <Account />
        <Model />
        {key && <Test key={key} />}
        {key && (
          <button className="btn primary" onClick={() => navigate("/tutor")}>
            Start a role-play
          </button>
        )}
        <Share />
      </main>
    </>
  );
}

/** Opened from a setup link: nothing changes until the learner accepts it. */
function SharedSetup() {
  const shared = useRoute().query.get("model");
  if (!shared) return null;
  const model = modelById(shared);
  const done = () => navigate("/tutor-setup", { replace: true });
  return (
    <div className="card stack">
      <strong>Shared setup</strong>
      <div className="small">{model ? `This link sets the model to ${model.name}. You sign in with your own free account.` : "This link names a model this version of the app doesn't offer."}</div>
      <div className="row">
        {model && (
          <button
            className="btn primary sm"
            onClick={() => {
              updateSettings({ tutorModel: model.id });
              done();
              toast("Setup applied.");
            }}
          >
            Use it
          </button>
        )}
        <button className="btn sm" onClick={done}>
          Ignore
        </button>
      </div>
    </div>
  );
}

function Account() {
  const t = useTutor();
  const [info, setInfo] = useState<KeyInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setInfo(null);
    setError(null);
    if (!t.key) return;
    let live = true;
    keyInfo().then((i) => live && setInfo(i), (e) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [t.key]);

  const problem = error ?? t.error;
  return (
    <>
      <div className="section-title">Account</div>
      <div className="card stack">
        {t.key ? (
          <div className="row">
            <div style={{ flex: 1 }}>
              <strong>Signed in to OpenRouter</strong>
              {info?.free && (
                <div className="muted small">
                  {info.free.remaining} of {info.free.limit} free requests left today
                </div>
              )}
            </div>
            <button className="btn sm" onClick={() => void signOut().then(() => toast("Signed out on this device."))}>
              Sign out
            </button>
          </div>
        ) : (
          <>
            <div className="small">The tutor uses free AI models through OpenRouter. You need a free account there, and no payment. Each account gets a limited number of free requests per day.</div>
            <button
              className="btn primary"
              disabled={t.signingIn || busy}
              onClick={() => {
                setError(null);
                signIn().catch((e) => setError(message(e)));
              }}
            >
              {t.signingIn ? "Signing in…" : "Sign in with OpenRouter"}
            </button>
          </>
        )}
        {problem && (
          <div className="small danger" role="alert">
            {problem}
          </div>
        )}
        <div className="muted small">
          What you write to the tutor goes to OpenRouter and the company running the model. Free models may keep it or train on it, so leave out personal details. You choose what is allowed in{" "}
          <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
            OpenRouter's privacy settings
          </a>
          ; free models may need training to be allowed there.
        </div>
        {t.key ? (
          <div className="muted small">
            Your key is stored only on this device and is not part of backups. Signing out removes it here; delete it for good{" "}
            <a href={KEYS_URL} target="_blank" rel="noreferrer">
              on OpenRouter
            </a>
            .
          </div>
        ) : (
          <details className="small">
            <summary>Sign-in doesn't come back to the app?</summary>
            <form
              className="stack"
              style={{ marginTop: 8 }}
              onSubmit={(e) => {
                e.preventDefault();
                setBusy(true);
                setError(null);
                saveOwnKey(paste.trim())
                  .then(() => setPaste(""), (x) => setError(message(x)))
                  .finally(() => setBusy(false));
              }}
            >
              <div>
                Create a key{" "}
                <a href={KEYS_URL} target="_blank" rel="noreferrer">
                  on OpenRouter
                </a>{" "}
                and paste it here.
              </div>
              <input className="input" type="password" autoComplete="off" aria-label="OpenRouter key" placeholder="sk-or-…" value={paste} onChange={(e) => setPaste(e.target.value)} />
              <button className="btn sm" disabled={!paste.trim() || busy}>
                {busy ? "Checking…" : "Save key"}
              </button>
            </form>
          </details>
        )}
      </div>
    </>
  );
}

function Model() {
  const chosen = modelById(useSettings().tutorModel)?.id ?? DEFAULT_MODEL;
  const [available, setAvailable] = useState<Set<string> | null>(null);
  useEffect(() => {
    let live = true;
    // Offline or unreachable: offer all of them.
    availableModels().then((a) => live && setAvailable(a), () => {});
    return () => {
      live = false;
    };
  }, []);
  return (
    <>
      <div className="section-title">Model</div>
      <div className="muted small">Free models are often busy. The tutor then tries the others.</div>
      <div className="list" role="radiogroup" aria-label="Model">
        {MODELS.map((m) => {
          const gone = available !== null && !available.has(m.id);
          return (
            <button key={m.id} className="list-item" role="radio" aria-checked={m.id === chosen} disabled={gone} style={gone ? { opacity: 0.5 } : undefined} onClick={() => updateSettings({ tutorModel: m.id })}>
              <span className="main">
                {m.name}
                <span className="sub" style={{ display: "block" }}>
                  {gone ? "No longer free on OpenRouter" : "Free"}
                </span>
              </span>
              {m.id === chosen && <Icon name="check" />}
            </button>
          );
        })}
      </div>
    </>
  );
}

function Test() {
  const course = useCourse();
  const model = modelById(useSettings().tutorModel) ?? modelById(DEFAULT_MODEL)!;
  const [result, setResult] = useState<{ text: string; by: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setResult(null);
    setError(null);
    try {
      const answer = await chat(model.id, [
        { role: "system", content: `You are a friendly ${course.name} teacher for English-speaking beginners (A1).` },
        { role: "user", content: `Greet me and ask me one simple question in ${course.name}. Then give the English translation on a new line. Plain text only.` },
      ]);
      setResult({ text: answer.text, by: answer.model === model.id ? model.name : `${modelById(answer.model)?.name} (${model.name} was busy)` });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="section-title">Test</div>
      <div className="card stack">
        <div className="small">Asks the model for a greeting in {course.name}. Uses one of today's free requests.</div>
        <button className="btn" disabled={busy} onClick={() => void run()}>
          {busy ? "Waiting, up to a minute…" : "Say hello"}
        </button>
        {result && (
          <div>
            <div style={{ whiteSpace: "pre-wrap" }}>{result.text}</div>
            <div className="muted small">{result.by}</div>
          </div>
        )}
        {error && (
          <div className="small danger" role="alert">
            {error}
          </div>
        )}
      </div>
    </>
  );
}

function Share() {
  const model = modelById(useSettings().tutorModel) ?? modelById(DEFAULT_MODEL)!;
  const share = async () => {
    const url = `${location.origin}${location.pathname}#/tutor-setup?${new URLSearchParams({ model: model.id })}`;
    try {
      if (matchMedia("(pointer: coarse)").matches && navigator.share) await navigator.share({ title: "Slova & Cuvinte tutor", url });
      else {
        await navigator.clipboard.writeText(url);
        toast("Setup link copied.");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast("The link could not be shared.");
    }
  };
  return (
    <>
      <div className="section-title">Share</div>
      <div className="card stack">
        <div className="small">The link opens this page with your model chosen. It never contains your key or progress; everyone signs in with their own account.</div>
        <button className="btn" onClick={() => void share()}>
          Share setup
        </button>
      </div>
    </>
  );
}
