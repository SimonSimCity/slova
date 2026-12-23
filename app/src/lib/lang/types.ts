// What a target language brings to the app beyond content/languages/: how its cards and tables look and what the
// "Word forms" quiz asks.

import type { ReactNode } from "react";
import type { Forms, Pos, WordEntry } from "../../../../content/schema.ts";

/** A form the "Word forms" quiz asks for: [path into the table, label, frame with ___ or null]. */
export type FormQuestion = [string, string, string | null];

export type AppLanguage = {
  /** The form a card shows (Russian with stress mark; Romanian nouns with article, verbs with "a"). */
  display(w: WordEntry): string;
  /** What the card's meta line adds after the part of speech (gender, aspect), or null. */
  meta(forms: Forms): string | null;
  /** The inflection table of a card, laid out per kind; null for kinds without one. */
  FormsTable(props: { forms: Forms }): ReactNode;
  /** Forms worth asking for, per kind of table. */
  formQuestions: Record<string, FormQuestion[]>;
  /** Placeholder of answer fields. */
  placeholder: string;
  /** How a typing quiz names a part of speech where answers need a note ("verb (with or without “a”)"). */
  posHint?: Partial<Record<Pos, string>>;
};
