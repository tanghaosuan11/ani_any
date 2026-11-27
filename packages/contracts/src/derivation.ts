import { z } from "zod";
import { DiagnosticSchema } from "./diagnostic";

/**
 * 推导（derivation 阶段 → content-model）：解答题按小问逐行推导。
 *
 * 一步 = 一个公式 + 一句不含公式符号的口语说明；一个小问 = 一组步骤。
 * 是内容事实，不含讲法：分幕、标题措辞、呈现形式都由下游决定。
 */

export const DerivationStepSchema = z.object({
  /** 本步的公式（LaTeX，不带 $）。 */
  latex: z.string().min(1),
  /** 本步的道理：一句口语说明，不含公式符号。 */
  say: z.string().min(1),
  /** 本步依据的主张 id（来自 knowledge 的 claims）；可选，没有就不填。 */
  claimRefs: z.array(z.string()).optional(),
});
export type DerivationStep = z.infer<typeof DerivationStepSchema>;

export const DerivationSectionSchema = z.object({
  id: z.string().min(1),
  /** 小问名称（如「平衡位置」），是题目结构事实。 */
  title: z.string(),
  steps: z.array(DerivationStepSchema).min(1),
});
export type DerivationSection = z.infer<typeof DerivationSectionSchema>;

export const DerivationBundleSchema = z.object({
  schemaVersion: z.literal("derivation-bundle/1"),
  id: z.string(),
  /** 空数组 = 没有推导（非解答题、未注入模型或生成失败）。 */
  sections: z.array(DerivationSectionSchema),
  diagnostics: z.array(DiagnosticSchema).optional(),
});
export type DerivationBundle = z.infer<typeof DerivationBundleSchema>;
