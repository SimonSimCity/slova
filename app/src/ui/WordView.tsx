// A word card's content: header, forms table, explanation, notes and examples. Used by the word page, study and lookups.

import type { ReactNode } from "react";
import { display, POS_LABEL, type CourseId, type Forms, type WordEntry } from "../lib/content.ts";
import { APP_LANGUAGES } from "../lib/lang/index.ts";
import { Inline, LevelBadge, Speak } from "./kit.tsx";

export function WordHead({ course, w, big = true }: { course: CourseId; w: WordEntry; big?: boolean }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row" style={{ gap: 6 }}>
        <span className={big ? "" : ""} style={{ fontSize: big ? "2rem" : "1.4rem", fontWeight: 700, lineHeight: 1.15, overflowWrap: "anywhere" }} lang={course}>
          {display(course, w)}
        </span>
        <Speak course={course} text={display(course, w)} size={22} />
      </div>
      <div className="muted small">
        [{w.pronunciation.simple}]{w.pronunciation.ipa ? <> · /{w.pronunciation.ipa}/</> : null}
      </div>
      <div style={{ fontSize: "1.1rem", fontWeight: 600 }}>{w.translations.join("; ")}</div>
    </div>
  );
}

export function WordMeta({ course, w, children }: { course: CourseId; w: WordEntry; children?: ReactNode }) {
  const meta = APP_LANGUAGES[course].meta(w.forms);
  return (
    <div className="row small muted" style={{ gap: 8 }}>
      <LevelBadge level={w.level} />
      <span>{POS_LABEL[w.pos]}</span>
      {meta && <span>· {meta}</span>}
      {children}
    </div>
  );
}

/** The inflection table of a card, laid out per kind by the course's language (lib/lang/). */
export function FormsTable({ course, forms }: { course: CourseId; forms: Forms }) {
  const Table = APP_LANGUAGES[course].FormsTable;
  return <Table forms={forms} />;
}

export function WordBody({ course, w, examples = 3 }: { course: CourseId; w: WordEntry; examples?: number }) {
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="prose">
        <p style={{ margin: 0 }}>
          <Inline text={w.explanation} />
        </p>
      </div>
      {w.forms.kind !== "none" && (
        <div className="card tight">
          <FormsTable course={course} forms={w.forms} />
        </div>
      )}
      {w.confusions && (
        <div className="note warn">
          <div className="h">Watch out</div>
          <Inline text={w.confusions} />
        </div>
      )}
      {w.mnemonic && (
        <div className="note">
          <div className="h">Memory aid</div>
          <Inline text={w.mnemonic} />
        </div>
      )}
      {w.examples.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          {w.examples.slice(0, examples).map((ex, i) => (
            <div className="example" key={i}>
              <Speak course={course} text={ex.text} />
              <div className="grow">
                <div className="t" lang={course}>
                  {ex.text} <LevelBadge level={ex.level} />
                </div>
                <div className="e">{ex.en}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
