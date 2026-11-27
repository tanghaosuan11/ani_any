import { z } from "zod";
import { DiagnosticSchema } from "./diagnostic";

/**
 * 横向能力（verification / coverage / render-qa）的产物合同：只报告，不改产物、不阻断阶段。
 * 字段必须可校验，不许用 `unknown` 或双重断言绕过。
 */

/* ---- coverage ---- */

export const CoverageStepSchema = z.object({
  stepRef: z.string(),
  beats: z.array(z.string()),
  nodes: z.array(z.string()),
  semanticRefs: z.array(z.string()),
});
export type CoverageStep = z.infer<typeof CoverageStepSchema>;

export const CoverageTraceSchema = z.object({
  steps: z.array(CoverageStepSchema),
  /** beat 引用了不存在的 step。 */
  unmatchedBeats: z.array(z.string()),
  /** node 绑定到了不存在的语义引用。 */
  unresolvedNodes: z.array(z.string()),
});
export type CoverageTrace = z.infer<typeof CoverageTraceSchema>;

export const CoverageReportSchema = z.object({
  schemaVersion: z.literal("coverage/1"),
  status: z.enum(["pass", "fail"]),
  /** 不通过的原因（error）与提示（info，如导演按策略故意不讲的步骤）。 */
  diagnostics: z.array(DiagnosticSchema),
  /** contentStep → beat → node → semanticRef 的追踪结果。 */
  coverage: CoverageTraceSchema,
});
export type CoverageReport = z.infer<typeof CoverageReportSchema>;

/* ---- verification ---- */

export const VerificationUncertainNarratedSchema = z.object({
  beatId: z.string(),
  claimId: z.string(),
  verification: z.enum(["verified", "unverified", "conflicting", "assumption"]),
});
export type VerificationUncertainNarrated = z.infer<typeof VerificationUncertainNarratedSchema>;

export const VerificationChecksSchema = z.object({
  totalClaims: z.number().int().nonnegative(),
  unverified: z.array(z.string()),
  conflicting: z.array(z.string()),
  /** 旁白引用了不存在的主张（数据完整性）。 */
  unknownClaimRefs: z.array(z.string()),
  /** 旁白讲了未核实 / 矛盾 / 假设的主张（D4：不确定的事实不得写成确定结论）。 */
  uncertainNarrated: z.array(VerificationUncertainNarratedSchema),
  /** 讲了、但没有任何支撑主张的步骤（推导、结论理由等无法确定关联的步骤）。 */
  unbackedSteps: z.array(z.string()),
  /** 讲了结论时的结论置信（knowledge 给出）。 */
  conclusionConfidence: z.enum(["high", "medium", "low"]).optional(),
});
export type VerificationChecks = z.infer<typeof VerificationChecksSchema>;

export const VerificationReportSchema = z.object({
  schemaVersion: z.literal("verification/2"),
  /** 主张溯源与不确定性检查的明细。 */
  checks: VerificationChecksSchema,
  /** 发现的问题（error：引用不存在的主张；warning：讲了未核实的主张、结论置信低；info：溯源覆盖情况）。 */
  diagnostics: z.array(DiagnosticSchema),
});
export type VerificationReport = z.infer<typeof VerificationReportSchema>;

/* ---- render-qa ---- */

export const RenderQaViewportSchema = z.object({ width: z.number(), height: z.number() });
export type RenderQaViewport = z.infer<typeof RenderQaViewportSchema>;

export const RenderQaCheckSchema = z.object({
  viewport: RenderQaViewportSchema,
  status: z.enum(["not-run", "skipped", "pass", "fail"]),
});
export type RenderQaCheck = z.infer<typeof RenderQaCheckSchema>;

export const RenderQaReportSchema = z.object({
  schemaVersion: z.literal("render-qa/1"),
  status: z.enum(["not-run", "skipped", "pass", "fail"]),
  viewports: z.array(RenderQaCheckSchema),
});
export type RenderQaReport = z.infer<typeof RenderQaReportSchema>;
