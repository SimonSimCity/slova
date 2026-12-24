// Word list: search across forms and translations, filters by status, level, part of speech and topic.

import { useEffect, useMemo, useRef, useState } from "react";
import { useCourse } from "../lib/course.tsx";
import { display, LEVELS, POS_LABEL, type Pos } from "../lib/content.ts";
import { useStates } from "../lib/activity.ts";
import { navigate } from "../lib/router.ts";
import { isDifficult, status, STATUS_LABEL, type Status } from "../lib/srs.ts";
import { fold } from "../lib/text.ts";
import { Empty, HomeActions, LevelBadge, TopBar } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import "./home-words.css";

type StatusFilter = "" | Status | "favorite" | "difficult";
type Filter = { q: string; status: StatusFilter; level: string; pos: string; tag: string };
const EMPTY: Filter = { q: "", status: "", level: "", pos: "", tag: "" };
const PAGE = 100;

function loadFilter(course: string): Filter {
  try {
    const raw = sessionStorage.getItem(`words-filter:${course}`);
    return raw ? { ...EMPTY, ...JSON.parse(raw) } : EMPTY;
  } catch {
    return EMPTY;
  }
}
/** Opens the word list showing one topic (from a word card's topic chip). */
export function openTopic(course: string, tag: string) {
  saveFilter(course, { ...EMPTY, tag });
  navigate("#/words");
}

function saveFilter(course: string, f: Filter) {
  try {
    sessionStorage.setItem(`words-filter:${course}`, JSON.stringify(f));
  } catch {
    /* storage unavailable */
  }
}

export default function Words() {
  const course = useCourse();
  const c = course.course;
  const states = useStates(c);
  const [f, setF] = useState<Filter>(() => loadFilter(c));
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setF(loadFilter(c)), [c]);
  useEffect(() => saveFilter(c, f), [c, f]);
  useEffect(() => setLimit(PAGE), [f]);
  const set = (p: Partial<Filter>) => setF((x) => ({ ...x, ...p }));

  // Search data per word, built once per course.
  const index = useMemo(
    () =>
      course.words.map((w) => ({
        w,
        head: fold(c, display(c, w)),
        lemma: fold(c, w.lemma),
        forms: [...(course.formsOf.get(w.id) ?? [])],
        tr: w.translations.map((t) => t.toLowerCase()),
      })),
    [course, c],
  );

  const results = useMemo(() => {
    const q = fold(c, f.q.trim());
    const qEn = f.q.trim().toLowerCase();
    const wordStart = new RegExp(`(^|[\\s(])${escape(qEn)}`);
    const out: { w: (typeof index)[number]["w"]; score: number }[] = [];
    for (const x of index) {
      const w = x.w;
      if (f.level && w.level !== f.level) continue;
      if (f.pos && w.pos !== f.pos) continue;
      if (f.tag && !w.tags.includes(f.tag as never)) continue;
      if (f.status) {
        const s = states?.get(w.id);
        if (f.status === "favorite") {
          if (!s?.favorite) continue;
        } else if (f.status === "difficult") {
          if (!isDifficult(s)) continue;
        } else if (status(s) !== f.status) continue;
      }
      let score = 0;
      if (q) {
        if (x.lemma === q || x.head === q) score = 0;
        else if (x.lemma.startsWith(q) || x.head.startsWith(q)) score = 1;
        else if (x.forms.some((s) => s === q)) score = 2;
        else if (x.tr.some((t) => t === qEn || t === "to " + qEn)) score = 2;
        else if (x.forms.some((s) => s.startsWith(q))) score = 3;
        else if (x.tr.some((t) => wordStart.test(t))) score = 4;
        else if (x.lemma.includes(q) || x.tr.some((t) => t.includes(qEn))) score = 5;
        else continue;
      }
      out.push({ w, score });
    }
    out.sort((a, b) => a.score - b.score || a.w.rank - b.w.rank);
    return out.map((x) => x.w);
  }, [index, f, states, c]);

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setLimit((l) => l + PAGE), { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [results, limit]);

  const filtered = f.status || f.level || f.pos || f.tag;
  const posList = useMemo(() => [...new Set(course.words.map((w) => w.pos))].sort() as Pos[], [course]);

  return (
    <>
      <TopBar title="Words" big actions={<HomeActions />} />
      <main className="page">
        <div className="search">
          <Icon name="search" />
          <input className="input" type="search" placeholder={`Search ${course.name} or English`} value={f.q} onChange={(e) => set({ q: e.target.value })} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        </div>
        <div className="filters">
          <select className={f.status ? "on" : ""} value={f.status} onChange={(e) => set({ status: e.target.value as StatusFilter })} aria-label="Status">
            <option value="">All statuses</option>
            {(["new", "learning", "mature", "known", "suspended"] as Status[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
            <option value="favorite">Favourites</option>
            <option value="difficult">Difficult</option>
          </select>
          <select className={f.level ? "on" : ""} value={f.level} onChange={(e) => set({ level: e.target.value })} aria-label="Level">
            <option value="">All levels</option>
            {LEVELS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
          <select className={f.pos ? "on" : ""} value={f.pos} onChange={(e) => set({ pos: e.target.value })} aria-label="Part of speech">
            <option value="">All word types</option>
            {posList.map((p) => (
              <option key={p} value={p}>
                {POS_LABEL[p]}
              </option>
            ))}
          </select>
          <select className={f.tag ? "on" : ""} value={f.tag} onChange={(e) => set({ tag: e.target.value })} aria-label="Topic">
            <option value="">All topics</option>
            {Object.entries(course.tags).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          {(filtered || f.q) && (
            <button className="chip" onClick={() => setF(EMPTY)}>
              <Icon name="x" size={14} /> Reset
            </button>
          )}
        </div>
        <div className="muted small" style={{ margin: "-4px 2px" }}>
          {results.length.toLocaleString("en")} word{results.length === 1 ? "" : "s"}
        </div>
        {results.length === 0 ? (
          <Empty icon="search" title="No words found">
            Try another spelling, or reset the filters.
          </Empty>
        ) : (
          <div className="list">
            {results.slice(0, limit).map((w) => {
              const s = states?.get(w.id);
              const st = status(s);
              return (
                <button key={w.id} className="list-item word-row" onClick={() => navigate(`/word/${encodeURIComponent(w.id)}`)}>
                  <LevelBadge level={w.level} />
                  <span className="main">
                    <span className="w" lang={c}>
                      {display(c, w)}
                    </span>
                    <div className="sub">{w.translations.slice(0, 3).join("; ")}</div>
                  </span>
                  {s?.favorite && (
                    <span className="star">
                      <Icon name="star" filled size={16} />
                    </span>
                  )}
                  <span className={"status-dot " + st} title={STATUS_LABEL[st]} />
                </button>
              );
            })}
          </div>
        )}
        {limit < results.length && <div ref={sentinel} style={{ height: 1 }} />}
      </main>
    </>
  );
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
