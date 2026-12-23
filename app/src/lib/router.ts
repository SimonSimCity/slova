// Hash router: works on any static host and offline. Routes look like #/word/ru:книга:noun?from=text.
// Each history entry carries its depth, so back() never leaves the app.

import { useSyncExternalStore } from "react";

export type Route = { path: string; parts: string[]; query: URLSearchParams };

function parse(): Route {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [path, qs] = raw.split("?");
  return { path, parts: path.split("/").filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(qs ?? "") };
}

let current = parse();
let depth = 0;
const listeners = new Set<() => void>();
const scroll = new Map<string, number>();

history.replaceState({ depth: 0 }, "");

function update() {
  scroll.set(current.path, window.scrollY);
  const state = history.state as { depth?: number } | null;
  // A plain <a href="#/…"> click creates an entry without state: give it one.
  if (state?.depth === undefined) history.replaceState({ depth: depth + 1 }, "");
  depth = (history.state as { depth: number }).depth;
  current = parse();
  listeners.forEach((l) => l());
  requestAnimationFrame(() => window.scrollTo(0, scroll.get(current.path) ?? 0));
}
window.addEventListener("popstate", update);
window.addEventListener("hashchange", () => {
  if (location.hash.replace(/^#/, "") !== current.path + (current.query.size ? "?" + current.query : "")) update();
});

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/** Builds a hash link: href("word", id) → "#/word/<id>". */
export const href = (...parts: string[]) => "#/" + parts.map(encodeURIComponent).join("/");

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const target = to.startsWith("#") ? to : "#" + to;
  if (opts.replace) history.replaceState({ depth }, "", target);
  else history.pushState({ depth: depth + 1 }, "", target);
  update();
}

/** Goes back one page within the app, or to the fallback when there is none. */
export function back(fallback = "#/") {
  if (depth > 0) history.back();
  else navigate(fallback, { replace: true });
}
