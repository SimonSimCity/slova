// Building blocks of the per-language forms tables.

export const GENDER: Record<string, string> = { m: "masculine", f: "feminine", n: "neuter", common: "common gender" };

/** A forms table: rows are [label, ...cells]; rows without any form are left out, missing cells show "—". */
export function Table({ lang, head, rows }: { lang: string; head?: string[]; rows: (string | null | undefined)[][] }) {
  return (
    <table className="forms-table" lang={lang}>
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
}
