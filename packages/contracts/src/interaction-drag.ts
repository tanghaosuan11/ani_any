import { MatchInteractionPayloadSchema, type MatchInteractionPayload } from "./interaction-match";
import type { InteractionKindDescriptor } from "./interaction";

/** drag：把条目拖到目标；状态与 match 相同，输入方式不同。 */

export const DRAG_KIND = "drag";
export const DRAG_SCHEMA_VERSION = "drag/1";
export const DRAG_FEATURE = "interaction.drag";

export const DragInteractionPayloadSchema = MatchInteractionPayloadSchema;
export type DragInteractionPayload = MatchInteractionPayload;

export function dragPayload(envelope: { kind: string; payload: Record<string, unknown> }): DragInteractionPayload | undefined {
  if (envelope.kind !== DRAG_KIND) return undefined;
  const parsed = DragInteractionPayloadSchema.safeParse(envelope.payload);
  return parsed.success ? parsed.data : undefined;
}

export const DRAG_DESCRIPTOR: InteractionKindDescriptor = {
  kind: DRAG_KIND,
  schemaVersion: DRAG_SCHEMA_VERSION,
  feature: DRAG_FEATURE,
  schema: DragInteractionPayloadSchema,
};
