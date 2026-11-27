import { z } from "zod";
import { InteractionEffectBindingSchema } from "./effect";
import { HitAreaSchema } from "./playable";
import type { InteractionKindDescriptor } from "./interaction";

/** choice：单选/多选题。payload 只带播放端需要的选项与作答点，不带文案。 */

export const CHOICE_KIND = "choice";
export const CHOICE_SCHEMA_VERSION = "choice/1";
export const CHOICE_FEATURE = "interaction.choice";

const ChoiceOptionStatesSchema = z.object({
  selected: z.string().min(1),
  correct: z.string().min(1),
  wrong: z.string().min(1),
});

export const ChoiceInteractionPayloadSchema = z.object({
  options: z
    .array(
      z.object({
        id: z.string().min(1),
        correct: z.boolean(),
        hitArea: HitAreaSchema,
        /** compile 生成的状态层节点 id；缺省时播放端退回自绘反馈。 */
        states: ChoiceOptionStatesSchema.optional(),
      })
    )
    .min(2),
  correct: z.array(z.string().min(1)).min(1),
  /** true = 多选（选中项可以多个）；false = 单选。 */
  multiple: z.boolean(),
  /** 到此时间点暂停等作答；由 compile 从 beat 区间换算。 */
  pauseAt: z.number().min(0),
  /** 暂停期间要隐藏的浮层节点；避免情景浮层盖住题目。 */
  hideWhenPaused: z.array(z.string().min(1)).optional(),
  /** 暂停期间恢复亮度的节点（被浮层压暗的幕）。 */
  undimWhenPaused: z.array(z.string().min(1)).optional(),
  /** 选择 / 提交 / 判对错后要执行的效果。 */
  effects: z.array(InteractionEffectBindingSchema).optional(),
});
export type ChoiceInteractionPayload = z.infer<typeof ChoiceInteractionPayloadSchema>;

export function choicePayload(envelope: { kind: string; payload: Record<string, unknown> }): ChoiceInteractionPayload | undefined {
  if (envelope.kind !== CHOICE_KIND) return undefined;
  const parsed = ChoiceInteractionPayloadSchema.safeParse(envelope.payload);
  return parsed.success ? parsed.data : undefined;
}

export const CHOICE_DESCRIPTOR: InteractionKindDescriptor = {
  kind: CHOICE_KIND,
  schemaVersion: CHOICE_SCHEMA_VERSION,
  feature: CHOICE_FEATURE,
  schema: ChoiceInteractionPayloadSchema,
};
