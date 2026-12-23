// The app's per-language parts, one module each (see types.ts). A new course adds its module here.

import type { CourseId } from "../../../../content/schema.ts";
import { ro } from "./ro.tsx";
import { ru } from "./ru.tsx";
import { tr } from "./tr.tsx";
import type { AppLanguage } from "./types.ts";

export const APP_LANGUAGES: Record<CourseId, AppLanguage> = { ru, ro, tr };
