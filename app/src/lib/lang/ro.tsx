// Romanian cards in the app: nouns with article, verbs with "a", the article and conjugation tables.

import type { Forms } from "../../../../content/schema.ts";
import { GENDER, Table } from "./table.tsx";
import type { AppLanguage } from "./types.ts";

const PERSONS: [string, string][] = [
  ["sg1", "eu"],
  ["sg2", "tu"],
  ["sg3", "el / ea"],
  ["pl1", "noi"],
  ["pl2", "voi"],
  ["pl3", "ei / ele"],
];

function FormsTable({ forms }: { forms: Forms }) {
  switch (forms.kind) {
    case "ro-noun":
      return (
        <Table
          lang="ro"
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
          <Table lang="ro" head={["", "Present"]} rows={PERSONS.map(([k, ro]) => [ro, forms.present[k as "sg1"]])} />
          <Table
            lang="ro"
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
      return <Table lang="ro" head={["", "Masculine", "Feminine"]} rows={[["Singular", forms.mSg, forms.fSg], ["Plural", forms.mPl, forms.fPl]]} />;
    default:
      return null;
  }
}

export const ro: AppLanguage = {
  display: (w) => (w.forms.kind === "ro-noun" && w.forms.sgIndef ? w.forms.sgIndef : w.forms.kind === "ro-verb" ? w.forms.infinitive : w.lemma),
  meta: (f) => (f.kind === "ro-noun" ? GENDER[f.gender] : null),
  FormsTable,
  formQuestions: {
    "ro-noun": [
      ["sgDef", "singular with the definite article", null],
      ["plIndef", "plural", "două ___"],
      ["plDef", "plural with the definite article", null],
    ],
    "ro-verb": [
      ["present.sg1", "present, 1st person singular", "eu ___"],
      ["present.sg3", "present, 3rd person singular", "el / ea ___"],
      ["present.pl1", "present, 1st person plural", "noi ___"],
      ["participle", "past participle", "am ___"],
      ["conjunctive3", "subjunctive, 3rd person", null],
    ],
    "ro-adj": [
      ["fSg", "feminine singular", null],
      ["mPl", "masculine plural", null],
      ["fPl", "feminine plural", null],
    ],
  },
  placeholder: "în română…",
  posHint: { verb: "verb (with or without “a”)" },
};
