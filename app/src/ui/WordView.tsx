// A word card's content: header, forms table, explanation, notes and examples. Used by the word page, study and lookups.

import type { ReactNode } from "react";
import { display, POS_LABEL, type CourseId, type Forms, type WordEntry } from "../lib/content.ts";
import { Inline, LevelBadge, Speak } from "./kit.tsx";

export function WordHead({ course, w, big = true }: { course: CourseId; w: WordEntry; big?: boolean }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row" style={{ gap: 6 }}>
        <span className={big ? "" : ""} style={{ fontSize: big ? "2rem" : "1.4rem", fontWeight: 700, lineHeight: 1.15, overflowWrap: "anywhere" }} lang={course}>
          {display(w)}
        </span>
        <Speak course={course} text={display(w)} size={22} />
      </div>
      <div className="muted small">
        [{w.pronunciation.simple}]{w.pronunciation.ipa ? <> · /{w.pronunciation.ipa}/</> : null}
      </div>
      <div style={{ fontSize: "1.1rem", fontWeight: 600 }}>{w.translations.join("; ")}</div>
    </div>
  );
}

export function WordMeta({ w, children }: { w: WordEntry; children?: ReactNode }) {
  return (
    <div className="row small muted" style={{ gap: 8 }}>
      <LevelBadge level={w.level} />
      <span>{POS_LABEL[w.pos]}</span>
      {w.forms.kind === "ru-verb" && <span>· {w.forms.aspect === "impf" ? "imperfective" : w.forms.aspect === "pf" ? "perfective" : "both aspects"}</span>}
      {(w.forms.kind === "ru-noun" || w.forms.kind === "ro-noun") && <span>· {GENDER[w.forms.gender]}</span>}
      {children}
    </div>
  );
}

const GENDER: Record<string, string> = { m: "masculine", f: "feminine", n: "neuter", common: "common gender" };
const RU_CASES: [string, string][] = [
  ["nom", "Nominative"],
  ["gen", "Genitive"],
  ["dat", "Dative"],
  ["acc", "Accusative"],
  ["ins", "Instrumental"],
  ["prep", "Prepositional"],
];
const PERSONS: [string, string, string][] = [
  ["sg1", "я", "eu"],
  ["sg2", "ты", "tu"],
  ["sg3", "он / она́", "el / ea"],
  ["pl1", "мы", "noi"],
  ["pl2", "вы", "voi"],
  ["pl3", "они́", "ei / ele"],
];

/** The inflection table of a card, laid out per kind. */
export function FormsTable({ course, forms }: { course: CourseId; forms: Forms }) {
  const T = ({ head, rows }: { head?: string[]; rows: (string | null | undefined)[][] }) => (
    <table className="forms-table" lang={course}>
      {head && (
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>
        {rows
          .filter((r) => r.slice(1).some((c) => c))
          .map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (j === 0 ? <th key={j}>{c}</th> : <td key={j}>{c ?? "—"}</td>))}
            </tr>
          ))}
      </tbody>
    </table>
  );
  switch (forms.kind) {
    case "ru-noun":
      if (forms.indeclinable) return <p className="muted small">Indeclinable: the same form in every case.</p>;
      return <T head={["", "Singular", "Plural"]} rows={RU_CASES.map(([k, l]) => [l, forms.singular?.[k as "nom"], forms.plural?.[k as "nom"]])} />;
    case "ru-verb":
      return (
        <div className="stack">
          <T head={["", forms.aspect === "pf" ? "Future" : "Present"]} rows={PERSONS.map(([k, ru]) => [ru, forms.nonPast[k as "sg1"]])} />
          <T head={["", "Past"]} rows={[["он", forms.past.m], ["она́", forms.past.f], ["оно́", forms.past.n], ["они́", forms.past.pl]]} />
          {forms.imperative && <T rows={[["Imperative", `${forms.imperative.sg}, ${forms.imperative.pl}`]]} />}
          {(forms.aspectPartner || forms.government) && (
            <T rows={[["Aspect partner", forms.aspectPartner], ["Takes", forms.government]]} />
          )}
        </div>
      );
    case "ru-adj":
      return (
        <div className="stack">
          <T head={["", "Masc.", "Fem.", "Neut.", "Plural"]} rows={[["Long", forms.long.m, forms.long.f, forms.long.n, forms.long.pl], ...(forms.short ? [["Short", forms.short.m, forms.short.f, forms.short.n, forms.short.pl]] : [])]} />
          {forms.comparative && <T rows={[["Comparative", forms.comparative]]} />}
        </div>
      );
    case "ro-noun":
      return (
        <T
          head={["", "Indefinite", "Definite"]}
          rows={[
            ["Singular", forms.sgIndef, forms.sgDef],
            ["Plural", forms.plIndef, forms.plDef],
            ["Gen./dat.", null, [forms.genDatSgDef, forms.genDatPlDef].filter(Boolean).join(", ") || null],
          ]}
        />
      );
    case "ro-verb":
      return (
        <div className="stack">
          <T head={["", "Present"]} rows={PERSONS.map(([k, , ro]) => [ro, forms.present[k as "sg1"]])} />
          <T
            rows={[
              ["Group", forms.group],
              ["Subjunctive", forms.conjunctive3],
              ["Participle", forms.participle],
              ["Imperative", forms.imperative ? `${forms.imperative.sg}, ${forms.imperative.pl}` : null],
            ]}
          />
        </div>
      );
    case "ro-adj":
      return <T head={["", "Masculine", "Feminine"]} rows={[["Singular", forms.mSg, forms.fSg], ["Plural", forms.mPl, forms.fPl]]} />;
    default:
      return null;
  }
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
