// The current course's content, loaded when the learner switches course.

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { loadCourse, type Course } from "./content.ts";
import { useSettings } from "./settings.ts";
import { Loading } from "../ui/kit.tsx";

const Ctx = createContext<Course | null>(null);

export function CourseProvider({ children }: { children: ReactNode }) {
  const { course } = useSettings();
  const [data, setData] = useState<Course | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setError(null);
    loadCourse(course).then(
      (c) => live && setData(c),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [course]);
  if (error) return <div className="empty">{error}<button className="btn" onClick={() => location.reload()}>Try again</button></div>;
  if (!data || data.course !== course) return <Loading />;
  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}

export function useCourse(): Course {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCourse outside CourseProvider");
  return c;
}
