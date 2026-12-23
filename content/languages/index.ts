// The target languages, one module each. A new course adds its id to COURSE_IDS (schema.ts) and its module here.

import type { CourseId } from "../schema.ts";
import { ro } from "./ro.ts";
import { ru } from "./ru.ts";
import { tr } from "./tr.ts";
import type { Language } from "./types.ts";

export type { Language } from "./types.ts";

export const LANGUAGES: Record<CourseId, Language> = { ru, ro, tr };
