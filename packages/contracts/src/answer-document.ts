import { z } from "zod";
import { DiagnosticSchema } from "./diagnostic";

/** 文本回答：不经过方向 / 组合 / 编译，供 answer workflow 使用。 */

export const AnswerBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("paragraph"), text: z.string() }),
  z.object({ type: z.literal("list"), items: z.array(z.string().min(1)).min(1) }),
  z.object({ type: z.literal("quote"), text: z.string() }),
  z.object({ type: z.literal("citation"), sourceRef: z.string(), label: z.string().optional() }),
]);
export type AnswerBlock = z.infer<typeof AnswerBlockSchema>;

/** 引用可带原文片段与偏移，便于界面显示来源；没有 source 时只有 sourceRef。 */
export const AnswerCitationSchema = z.object({
  sourceRef: z.string(),
  label: z.string().optional(),
  quote: z.string().optional(),
  documentRef: z.string().optional(),
  documentTitle: z.string().optional(),
  start: z.number().optional(),
  end: z.number().optional(),
});
export type AnswerCitation = z.infer<typeof AnswerCitationSchema>;

export const AnswerDocumentSchema = z.object({
  schemaVersion: z.literal("answer/1"),
  id: z.string().min(1),
  blocks: z.array(AnswerBlockSchema),
  citations: z.array(AnswerCitationSchema).default([]),
  confidence: z.enum(["high", "medium", "low"]).optional(),
  diagnostics: z.array(DiagnosticSchema).optional(),
});
export type AnswerDocument = z.infer<typeof AnswerDocumentSchema>;
