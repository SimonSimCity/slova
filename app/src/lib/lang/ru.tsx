// Russian cards in the app: stressed headword, case and conjugation tables.

import type { Forms } from "../../../../content/schema.ts";
import { GENDER, Table } from "./table.tsx";
import type { AppLanguage } from "./types.ts";

const CASES: [string, string][] = [
  ["nom", "Nominative"],
  ["gen", "Genitive"],
  ["dat", "Dative"],
  ["acc", "Accusative"],
  ["ins", "Instrumental"],
  ["prep", "Prepositional"],
];
const PERSONS: [string, string][] = [
  ["sg1", "я"],
  ["sg2", "ты"],
  ["sg3", "он / она́"],
  ["pl1", "мы"],
  ["pl2", "вы"],
  ["pl3", "они́"],
];

function FormsTable({ forms }: { forms: Forms }) {
  switch (forms.kind) {
    case "ru-noun":
      if (forms.indeclinable) return <p className="muted small">Indeclinable: the same form in every case.</p>;
      return <Table lang="ru" head={["", "Singular", "Plural"]} rows={CASES.map(([k, l]) => [l, forms.singular?.[k as "nom"], forms.plural?.[k as "nom"]])} />;
    case "ru-verb":
      return (
        <div className="stack">
          <Table lang="ru" head={["", forms.aspect === "pf" ? "Future" : "Present"]} rows={PERSONS.map(([k, ru]) => [ru, forms.nonPast[k as "sg1"]])} />
          <Table lang="ru" head={["", "Past"]} rows={[["он", forms.past.m], ["она́", forms.past.f], ["оно́", forms.past.n], ["они́", forms.past.pl]]} />
          {forms.imperative && <Table lang="ru" rows={[["Imperative", `${forms.imperative.sg}, ${forms.imperative.pl}`]]} />}
          {(forms.aspectPartner || forms.government) && (
            <Table lang="ru" rows={[["Aspect partner", forms.aspectPartner], ["Takes", forms.government]]} />
          )}
        </div>
      );
    case "ru-adj":
      return (
        <div className="stack">
          <Table lang="ru" head={["", "Masc.", "Fem.", "Neut.", "Plural"]} rows={[["Long", forms.long.m, forms.long.f, forms.long.n, forms.long.pl], ...(forms.short ? [["Short", forms.short.m, forms.short.f, forms.short.n, forms.short.pl]] : [])]} />
          {forms.comparative && <Table lang="ru" rows={[["Comparative", forms.comparative]]} />}
        </div>
      );
    default:
      return null;
  }
}

export const ru: AppLanguage = {
  display: (w) => w.stressed || w.lemma,
  meta: (f) => (f.kind === "ru-verb" ? (f.aspect === "impf" ? "imperfective" : f.aspect === "pf" ? "perfective" : "both aspects") : f.kind === "ru-noun" ? GENDER[f.gender] : null),
  FormsTable,
  formQuestions: {
    "ru-noun": [
      ["singular.gen", "genitive singular", "нет ___"],
      ["singular.prep", "prepositional singular", "в / о ___"],
      ["plural.nom", "nominative plural", null],
      ["singular.ins", "instrumental singular", "с ___"],
      ["plural.gen", "genitive plural", "мно́го ___"],
    ],
    "ru-verb": [
      ["nonPast.sg1", "1st person singular", "я ___"],
      ["nonPast.sg2", "2nd person singular", "ты ___"],
      ["nonPast.pl3", "3rd person plural", "они́ ___"],
      ["past.f", "past, feminine", "она́ ___"],
      ["imperative.sg", "imperative (ты)", null],
    ],
    "ru-adj": [
      ["long.f", "feminine", null],
      ["long.n", "neuter", null],
      ["long.pl", "plural", null],
      ["short.m", "short form, masculine", null],
    ],
  },
  placeholder: "по-русски…",
};
