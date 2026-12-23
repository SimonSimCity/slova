// Turkish cards in the app: the case and possessive tables of nouns, the main tenses of verbs.

import type { Forms } from "../../../../content/schema.ts";
import { Table } from "./table.tsx";
import type { AppLanguage } from "./types.ts";

const CASES: [string, string][] = [
  ["nom", "Nominative"],
  ["acc", "Accusative (the …)"],
  ["dat", "Dative (to)"],
  ["loc", "Locative (in, at)"],
  ["abl", "Ablative (from)"],
  ["gen", "Genitive (of)"],
];
const PERSONS: [string, string][] = [
  ["sg1", "ben"],
  ["sg2", "sen"],
  ["sg3", "o"],
  ["pl1", "biz"],
  ["pl2", "siz"],
  ["pl3", "onlar"],
];
const POSSESSORS: [string, string][] = [
  ["sg1", "my"],
  ["sg2", "your"],
  ["sg3", "his, her, its"],
  ["pl1", "our"],
  ["pl2", "your (pl.)"],
  ["pl3", "their"],
];

function FormsTable({ forms }: { forms: Forms }) {
  switch (forms.kind) {
    case "tr-noun":
      return (
        <div className="stack">
          <Table lang="tr" head={["", "Singular", "Plural"]} rows={CASES.map(([k, l]) => [l, forms.singular[k as "nom"], forms.plural?.[k as "nom"]])} />
          {forms.possessive && <Table lang="tr" head={["", "Possessive"]} rows={POSSESSORS.map(([k, l]) => [l, forms.possessive![k as "sg1"]])} />}
        </div>
      );
    case "tr-verb":
      return (
        <div className="stack">
          <Table lang="tr" head={["", "Present", "Past", "Future"]} rows={PERSONS.map(([k, p]) => [p, forms.present[k as "sg1"], forms.past[k as "sg1"], forms.future[k as "sg1"]])} />
          <Table
            lang="tr"
            rows={[
              ["Aorist", `${forms.aorist.positive}, not: ${forms.aorist.negative}`],
              ["Negative", `${forms.negative.present}, ${forms.negative.past}`],
              ["Imperative", `${forms.imperative.sg}, ${forms.imperative.pl}`],
              ["Takes", forms.government],
            ]}
          />
        </div>
      );
    default:
      return null;
  }
}

export const tr: AppLanguage = {
  display: (w) => w.lemma,
  meta: (f) => (f.kind === "tr-verb" ? `aorist ${f.aorist.positive}` : null),
  FormsTable,
  formQuestions: {
    "tr-noun": [
      ["singular.acc", "accusative (definite)", "___ gördüm"],
      ["singular.dat", "dative (to …)", null],
      ["singular.loc", "locative (in / at …)", null],
      ["singular.abl", "ablative (from …)", null],
      ["plural.nom", "plural", null],
      ["possessive.sg1", "my …", null],
    ],
    "tr-verb": [
      ["present.sg1", "present continuous, ben", "ben ___"],
      ["past.sg1", "past, ben", "dün ___"],
      ["future.sg1", "future, ben", "yarın ___"],
      ["aorist.positive", "aorist, o", "o ___"],
      ["negative.present", "negative present, o", "o ___"],
      ["present.pl3", "present continuous, onlar", "onlar ___"],
    ],
  },
  placeholder: "Türkçe…",
};
