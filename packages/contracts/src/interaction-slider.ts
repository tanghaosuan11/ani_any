import { z } from "zod";
import { HitAreaSchema } from "./playable";
import type { InteractionKindDescriptor } from "./interaction";

/** slider：拖动连续改变参数；不暂停、不判分。 */

export const SLIDER_KIND = "slider";
export const SLIDER_SCHEMA_VERSION = "slider/1";
export const SLIDER_FEATURE = "interaction.slider";

export const SliderInteractionPayloadSchema = z.object({
  parameter: z.string().min(1),
  min: z.number(),
  max: z.number(),
  step: z.number().positive().optional(),
  value: z.number(),
  /** 被参数化的场景节点（parametric 的键都以它开头）。 */
  targetNodeId: z.string().min(1),
  /** 轨道命中区（世界坐标，compile 由节点位置推出）。 */
  track: HitAreaSchema,
});
export type SliderInteractionPayload = z.infer<typeof SliderInteractionPayloadSchema>;

export function sliderPayload(envelope: { kind: string; payload: Record<string, unknown> }): SliderInteractionPayload | undefined {
  if (envelope.kind !== SLIDER_KIND) return undefined;
  const parsed = SliderInteractionPayloadSchema.safeParse(envelope.payload);
  return parsed.success ? parsed.data : undefined;
}

export const SLIDER_DESCRIPTOR: InteractionKindDescriptor = {
  kind: SLIDER_KIND,
  schemaVersion: SLIDER_SCHEMA_VERSION,
  feature: SLIDER_FEATURE,
  schema: SliderInteractionPayloadSchema,
};
