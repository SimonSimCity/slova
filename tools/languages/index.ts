// The pipeline's per-language parts, one module each (see types.ts). A new course adds its module here.

import type { CourseId } from "../../content/schema.ts";
import { ro } from "./ro.ts";
import { ru } from "./ru.ts";
import { tr } from "./tr.ts";
import type { LanguageTools } from "./types.ts";

export type { CheckContext, Dict, LanguageTools } from "./types.ts";

export const TOOLS: Record<CourseId, LanguageTools> = { ru, ro, tr };
