// Shared UI pieces.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon.tsx";
import { back, navigate, useRoute } from "../lib/router.ts";
import { parseInline, parseMarkdown } from "../lib/text.ts";
import { toggle, useSpeaking, useTts, voicesListed } from "../lib/tts.ts";
import type { Gender } from "../lib/gender.ts";
import { LANGUAGES } from "../../../content/languages/index.ts";
import { COURSES, type CourseId, type Level } from "../lib/content.ts";
import { APP_LANGUAGES } from "../lib/lang/index.ts";
import { updateSettings, useSettings } from "../lib/settings.ts";

export function TopBar({ title, big, onBack, close, actions, children }: { title?: ReactNode; big?: boolean; onBack?: (() => void) | true; close?: () => void; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="topbar">
      {onBack && (
        <button className="icon-btn" aria-label="Back" onClick={onBack === true ? () => back() : onBack}>
          <Icon name="back" />
        </button>
      )}
      {close && (
        <button className="icon-btn" aria-label="Close" onClick={close}>
          <Icon name="close" />
        </button>
      )}
      <div className={"title" + (big ? " big" : "")}>{title}</div>
      {children}
      {actions}
    </header>
  );
}

/** The right side of a tab page's top bar: course switch, statistics, settings. */
export function HomeActions() {
  return (
    <>
      <CourseSwitch />
      <button className="icon-btn" aria-label="Statistics" onClick={() => navigate("/stats")}>
        <Icon name="stats" />
      </button>
      <button className="icon-btn" aria-label="Settings" onClick={() => navigate("/settings")}>
        <Icon name="settings" />
      </button>
    </>
  );
}

export function CourseSwitch() {
  const s = useSettings();
  const [open, setOpen] = useState(false);
  const mine = COURSES.find((c) => c.id === s.course) ?? COURSES[0];
  if (!mine) return null;
  // Two courses: one tap switches. More: a sheet to choose from.
  const other = COURSES.length === 2 ? COURSES.find((c) => c.id !== mine.id)! : null;
  return (
    <>
      <button className="course-chip" title={other ? `Switch to ${other.name}` : "Choose a course"} onClick={() => (other ? updateSettings({ course: other.id }) : setOpen(true))}>
        <span className="dot" />
        {mine.native}
        <Icon name="swap" size={16} />
      </button>
      {open && (
        <Sheet onClose={() => setOpen(false)}>
          <h2 style={{ marginBottom: 10 }}>Course</h2>
          <div className="list">
            {COURSES.map((c) => (
              <button
                key={c.id}
                className="list-item"
                data-course={c.id}
                onClick={() => {
                  updateSettings({ course: c.id });
                  setOpen(false);
                }}
              >
                <span className="course-dot" />
                <span className="main">
                  {c.native} <span className="muted small">· {c.name}</span>
                </span>
                {c.id === mine.id && <Icon name="check" />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

const TABS: { path: string; label: string; icon: IconName }[] = [
  { path: "/", label: "Today", icon: "today" },
  { path: "/learn", label: "Learn", icon: "cards" },
  { path: "/words", label: "Words", icon: "words" },
  { path: "/grammar", label: "Grammar", icon: "grammar" },
  { path: "/read", label: "Read", icon: "read" },
];

export function TabBar() {
  const { path } = useRoute();
  const active = TABS.slice()
    .reverse()
    .find((t) => (t.path === "/" ? path === "/" : path.startsWith(t.path)));
  return (
    <div className="tabbar">
      <nav>
        {TABS.map((t) => (
          <button key={t.path} className={active === t ? "on" : ""} onClick={() => navigate(t.path, { replace: true })}>
            <span className="pill">
              <Icon name={t.icon} />
            </span>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

export const LevelBadge = ({ level }: { level: Level | string }) => <span className={"badge " + level}>{level}</span>;

/**
 * Speaker button for a text in the course language; a stop button while the text plays. Without a voice for the
 * language it says where to install one instead of speaking.
 */
export function Speak({ course, text, rate, size, speaker, gender }: { course: CourseId; text: string; rate?: number; size?: number; speaker?: "A" | "B"; gender?: Gender | null }) {
  const status = useTts(course);
  const playing = useSpeaking(course, text);
  const { speech } = useSettings();
  if (status === "unavailable" || !speech) return null;
  // Before the browser lists its voices, a tap waits for them (speak does).
  const missing = status === "missing" && voicesListed();
  return (
    <button
      className={"icon-btn" + (missing ? " off" : "")}
      style={size ? { width: size + 14, height: size + 14 } : undefined}
      aria-label={playing ? "Stop" : "Listen"}
      onClick={(e) => {
        e.stopPropagation();
        if (missing) toast(`No ${LANGUAGES[course].name} voice on this device: download one in Settings.`);
        else toggle(course, text, { rate, speaker, gender });
      }}
    >
      <Icon name={playing ? "stop" : "speaker"} size={size ?? 20} />
    </button>
  );
}

export function Bar({ value, max = 1, color, thin }: { value: number; max?: number; color?: string; thin?: boolean }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={"bar" + (thin ? " thin" : "")}>
      <span style={{ width: pct + "%", background: color }} />
    </div>
  );
}

export function Ring({ value, max, size = 56, children }: { value: number; max: number; size?: number; children?: ReactNode }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div style={{ position: "relative", width: size, height: size, flex: "none" }}>
      <svg className="ring" width={size} height={size}>
        <circle className="track" cx={size / 2} cy={size / 2} r={r} />
        <circle className="val" cx={size / 2} cy={size / 2} r={r} strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: size > 50 ? "0.8rem" : "0.7rem", fontWeight: 700 }}>{children}</div>
    </div>
  );
}

export function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((s, i) => (s.bold ? <strong key={i}>{s.text}</strong> : s.italic ? <em key={i}>{s.text}</em> : <span key={i}>{s.text}</span>))}
    </>
  );
}

/** The lessons' Markdown subset. */
export function RichText({ text }: { text: string }) {
  return (
    <div className="prose">
      {parseMarkdown(text).map((b, i) =>
        b.kind === "p" ? (
          <p key={i}>
            <Inline text={b.text} />
          </p>
        ) : (
          <ul key={i}>
            {b.items.map((it, j) => (
              <li key={j}>
                <Inline text={it} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

export function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  // Rendered into <body>: inside the sticky, blurred top bar a fixed sheet would be trapped under the tab bar.
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog">
        <div className="grab" />
        {children}
      </div>
    </>,
    document.body,
  );
}

export const Loading = () => <div className="spinner" aria-label="Loading" />;

export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <div style={{ fontWeight: 650, color: "var(--text)" }}>{title}</div>
      {children}
    </div>
  );
}

let toastSet: ((t: string | null) => void) | null = null;
export function toast(text: string) {
  toastSet?.(text);
}
export function Toaster() {
  const [t, setT] = useState<string | null>(null);
  useEffect(() => {
    toastSet = setT;
    return () => {
      toastSet = null;
    };
  }, []);
  useEffect(() => {
    if (!t) return;
    const id = setTimeout(() => setT(null), Math.max(2600, t.length * 60));
    return () => clearTimeout(id);
  }, [t]);
  return t ? <div className="toast">{t}</div> : null;
}

// ---------- Answer input with the letters a keyboard may lack ----------

/** Text field for answers in the course language: letter buttons (Romanian diacritics), optional on-screen keyboard (Cyrillic). */
export function AnswerInput({ course, value, onChange, onSubmit, state, disabled, placeholder, autoFocus = true }: { course: CourseId; value: string; onChange: (v: string) => void; onSubmit: () => void; state?: "right" | "wrong" | "near" | null; disabled?: boolean; placeholder?: string; autoFocus?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const s = useSettings();
  const [kbd, setKbd] = useState(s.cyrillicKeyboard);
  const { letters, keyboard } = LANGUAGES[course];
  useEffect(() => {
    if (autoFocus && !disabled && !(keyboard && kbd)) ref.current?.focus({ preventScroll: true });
  }, [autoFocus, disabled, keyboard, kbd]);
  const insert = (ch: string) => {
    const el = ref.current;
    if (!el) return onChange(value + ch);
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + ch + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.setSelectionRange(start + ch.length, start + ch.length);
    });
  };
  return (
    <div className="stack">
      <div className="row">
        <input
          ref={ref}
          className={"input" + (state ? " " + state : "")}
          value={value}
          disabled={disabled}
          placeholder={placeholder ?? APP_LANGUAGES[course].placeholder}
          lang={course}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          inputMode={keyboard && kbd ? "none" : "text"}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onSubmit();
            }
          }}
        />
        {keyboard && (
          <button
            className={"icon-btn" + (kbd ? " on" : "")}
            aria-label="On-screen keyboard"
            onClick={() => {
              setKbd(!kbd);
              updateSettings({ cyrillicKeyboard: !kbd });
            }}
          >
            <Icon name="keyboard" />
          </button>
        )}
      </div>
      {!disabled && letters && (
        <div className="letters">
          {letters.map((l) => (
            <button key={l} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(l)}>
              {l}
            </button>
          ))}
        </div>
      )}
      {!disabled && keyboard && kbd && (
        <div className="kbd">
          {keyboard.map((r, i) => (
            <div className="krow" key={i}>
              {[...r].map((l) => (
                <button key={l} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(l)}>
                  {l}
                </button>
              ))}
              {i === keyboard.length - 1 && (
                <button className="wide" onMouseDown={(e) => e.preventDefault()} onClick={() => onChange(value.slice(0, -1))}>
                  ⌫
                </button>
              )}
            </div>
          ))}
          <div className="krow">
            <button className="wide" style={{ maxWidth: 70 }} onMouseDown={(e) => e.preventDefault()} onClick={() => insert("-")}>
              -
            </button>
            <button style={{ maxWidth: 220, flex: 6 }} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(" ")}>
              space
            </button>
            <button className="wide" style={{ maxWidth: 90 }} onMouseDown={(e) => e.preventDefault()} onClick={onSubmit}>
              ⏎
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The solution with the letters the learner got wrong in bold. */
export function Solution({ text, wrong }: { text: string; wrong: boolean[] }) {
  return (
    <span className="solution">
      {[...text].map((c, i) => (wrong[i] ? <b key={i}>{c}</b> : <span key={i}>{c}</span>))}
    </span>
  );
}
