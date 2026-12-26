// App shell: routes, tab bar and the current course.

import { lazy, Suspense } from "react";
import { useRoute } from "./lib/router.ts";
import { CourseProvider } from "./lib/course.tsx";
import { TabBar, Toaster } from "./ui/kit.tsx";
import { UpdateBanner } from "./ui/UpdateBanner.tsx";
import Today from "./screens/Today.tsx";
import Learn from "./screens/Learn.tsx";
import Study from "./screens/Study.tsx";
import Words from "./screens/Words.tsx";
import WordDetail from "./screens/WordDetail.tsx";
import Grammar from "./screens/Grammar.tsx";
import Lesson from "./screens/Lesson.tsx";
import LessonPractice from "./screens/LessonPractice.tsx";
import Read from "./screens/Read.tsx";
import Passage from "./screens/Passage.tsx";
import PassageQuiz from "./screens/PassageQuiz.tsx";
import Tests from "./screens/Tests.tsx";
import TestRun from "./screens/TestRun.tsx";
import Levels from "./screens/Levels.tsx";
import Stats from "./screens/Stats.tsx";
import Settings from "./screens/Settings.tsx";
import Tutor from "./screens/Tutor.tsx";
import TutorSetup from "./screens/TutorSetup.tsx";

// The voice test loads the ONNX runtime: only when opened.
const VoiceTest = lazy(() => import("./screens/VoiceTest.tsx"));

/** Routes without the tab bar: focused flows. */
const FULL = new Set(["study", "practice", "quiz", "test-run"]);

export function App() {
  const route = useRoute();
  const [head, id, sub] = route.parts;
  const full = FULL.has(head) || sub === "practice" || sub === "quiz" || (head === "tutor" && id !== undefined);
  let screen;
  switch (head) {
    case undefined:
      screen = <Today />;
      break;
    case "learn":
      screen = <Learn />;
      break;
    case "study":
      screen = <Study mode={(id as "normal" | "extra" | "difficult") ?? "normal"} />;
      break;
    case "words":
      screen = <Words />;
      break;
    case "word":
      screen = <WordDetail id={id} />;
      break;
    case "grammar":
      screen = <Grammar />;
      break;
    case "lesson":
      screen = sub === "practice" ? <LessonPractice id={id} /> : <Lesson id={id} />;
      break;
    case "read":
      screen = <Read />;
      break;
    case "text":
      screen = sub === "quiz" ? <PassageQuiz id={id} /> : <Passage id={id} />;
      break;
    case "tests":
      screen = <Tests />;
      break;
    case "test-run":
      screen = <TestRun key={route.path + "?" + route.query} level={id} sections={route.query.get("sections")?.split(",") ?? []} />;
      break;
    case "levels":
      screen = <Levels />;
      break;
    case "stats":
      screen = <Stats />;
      break;
    case "settings":
      screen = <Settings />;
      break;
    case "tutor":
      screen = <Tutor id={id} />;
      break;
    case "tutor-setup":
      screen = <TutorSetup />;
      break;
    case "voice-test":
      screen = (
        <Suspense fallback={null}>
          <VoiceTest />
        </Suspense>
      );
      break;
    default:
      screen = <Today />;
  }
  return (
    <div className="app">
      <CourseProvider>
        {screen}
        {!full && <TabBar />}
      </CourseProvider>
      <Toaster />
      <UpdateBanner />
    </div>
  );
}
