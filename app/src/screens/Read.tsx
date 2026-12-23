// Read tab: the course's reading texts by level, with the best quiz result per text.

import { useState } from "react";
import { useCourse } from "../lib/course.tsx";
import { LEVELS, type Level } from "../lib/content.ts";
import { bestScores, TEXT_PASS, useAttempts } from "../lib/activity.ts";
import { navigate } from "../lib/router.ts";
import { useSettings } from "../lib/settings.ts";
import { Bar, HomeActions, TopBar } from "../ui/kit.tsx";
import { Icon, type IconName } from "../ui/Icon.tsx";
import { LevelChips, ScoreStatus } from "./Grammar.tsx";
import "./grammar-reading.css";

export const KIND_ICON: Record<string, IconName> = { dialogue: "mic", story: "read", message: "pen", email: "pen", notice: "test", article: "words" };
export const KIND_LABEL: Record<string, string> = { dialogue: "Dialogue", story: "Story", message: "Message", email: "Email", notice: "Notice", article: "Article" };

export default function Read() {
  const course = useCourse();
  const settings = useSettings();
  const attempts = useAttempts(course.course);
  const [level, setLevel] = useState<Level | "all">(settings.courses[course.course].level);
  const best = bestScores(attempts, "text");
  const understood = course.texts.filter((t) => (best.get(t.id)?.best ?? 0) >= TEXT_PASS).length;
  const levels = level === "all" ? LEVELS : [level];

  return (
    <>
      <TopBar title="Read" big actions={<HomeActions />} />
      <main className="page">
        <div className="card tight stack" style={{ gap: 8 }}>
          <div className="spread small">
            <span style={{ fontWeight: 650 }}>
              {understood} of {course.texts.length} texts understood
            </span>
            <span className="muted">quiz ≥ {Math.round(TEXT_PASS * 100)} %</span>
          </div>
          <Bar value={understood} max={course.texts.length} />
        </div>
        <LevelChips value={level} onChange={setLevel} />
        {levels.map((lv) => {
          const texts = course.texts.filter((t) => t.level === lv);
          if (!texts.length) return null;
          return (
            <section key={lv} className="stack">
              <div className="section-title">
                {lv} · {texts.filter((t) => (best.get(t.id)?.best ?? 0) >= TEXT_PASS).length}/{texts.length}
              </div>
              <div className="list">
                {texts.map((t) => (
                  <button key={t.id} className="list-item" onClick={() => navigate(`/text/${encodeURIComponent(t.id)}`)}>
                    <span className="kind-icon" title={KIND_LABEL[t.kind]}>
                      <Icon name={KIND_ICON[t.kind] ?? "read"} />
                    </span>
                    <div className="main">
                      <div style={{ fontWeight: 600 }} lang={course.course}>
                        {t.title}
                      </div>
                      <div className="sub">
                        {t.titleEn} · {KIND_LABEL[t.kind]}
                      </div>
                    </div>
                    <ScoreStatus best={best.get(t.id)?.best} pass={TEXT_PASS} />
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </main>
    </>
  );
}
