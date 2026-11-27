import { z } from "zod";
import type { InteractionKindDescriptor } from "./interaction";

/** fill：一个或多个答案输入（数字 / 文本）；不依赖几何命中区。 */

export const FILL_KIND = "fill";
export const FILL_SCHEMA_VERSION = "fill/1";
export const FILL_FEATURE = "interaction.fill";

const FillInputSchema = z.enum(["number", "text"]);

/** 多空题的一个空：答案、单位、键盘都独立。 */
export const FillBlankSchema = z.object({
  id: z.string().min(1),
  /** 空前的提示（如「x =」「质量」）；缺省不显示。 */
  label: z.string().optional(),
  input: FillInputSchema,
  /** 可接受的答案（文本去首尾空格；数字按容差比较）。 */
  answers: z.array(z.string().min(1)).min(1),
  tolerance: z.number().nonnegative().optional(),
  unit: z.string().min(1).optional(),
  keypad: z.boolean().optional(),
});
export type FillBlank = z.infer<typeof FillBlankSchema>;

const FillCommon = {
  /** 到此时间点暂停等作答。 */
  pauseAt: z.number().min(0),
  /** 题板上的提示（由 composition 给，不由组件猜）。 */
  label: z.string().optional(),
  /** 多空计分：all = 全对才算对；partial = 逐空统计（默认 all）。 */
  scoring: z.enum(["all", "partial"]).optional(),
};

/** 单空与多空共用 fill/1；多空优先匹配，旧 payload 仍走单空。 */
export const FillInteractionPayloadSchema = z.union([
  z.object({ ...FillCommon, blanks: z.array(FillBlankSchema).min(2) }),
  z.object({
    ...FillCommon,
    input: FillInputSchema,
    answers: z.array(z.string().min(1)).min(1),
    tolerance: z.number().nonnegative().optional(),
    unit: z.string().min(1).optional(),
    keypad: z.boolean().optional(),
  }),
]);
export type FillInteractionPayload = z.infer<typeof FillInteractionPayloadSchema>;

export function fillPayload(envelope: { kind: string; payload: Record<string, unknown> }): FillInteractionPayload | undefined {
  if (envelope.kind !== FILL_KIND) return undefined;
  const parsed = FillInteractionPayloadSchema.safeParse(envelope.payload);
  return parsed.success ? parsed.data : undefined;
}

export const FILL_DESCRIPTOR: InteractionKindDescriptor = {
  kind: FILL_KIND,
  schemaVersion: FILL_SCHEMA_VERSION,
  feature: FILL_FEATURE,
  schema: FillInteractionPayloadSchema,
};
