import { z } from "zod";

/**
 * 交互模式（PatternCatalog）。
 *
 * 交互模式是受约束的语义操作，不是任意自然语言；新增模式不改 Director。
 */
export const PATTERNS = [
  "tap-to-reveal",
  "single-choice",
  "multi-choice",
  "drag-to-target",
  "slider",
  "step-through",
] as const;

export type PatternId = (typeof PATTERNS)[number];

export const PatternIdSchema = z.enum(PATTERNS);
