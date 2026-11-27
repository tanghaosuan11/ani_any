import { z } from "zod";
import { PlayableInteractionSchema } from "./playable";
import type { InteractionKindDescriptor } from "./interaction";

/** reveal：点按展开。v3 下与 choice 共用信封；playable/2 仍保留原来的 kind 字段。 */

export const REVEAL_KIND = "reveal";
export const REVEAL_SCHEMA_VERSION = "reveal/1";
export const REVEAL_FEATURE = "interaction.reveal";

export const RevealInteractionPayloadSchema = PlayableInteractionSchema.omit({ id: true, kind: true });
export type RevealInteractionPayload = z.infer<typeof RevealInteractionPayloadSchema>;

export function revealPayload(envelope: { kind: string; payload: Record<string, unknown> }): RevealInteractionPayload | undefined {
  if (envelope.kind !== REVEAL_KIND) return undefined;
  const parsed = RevealInteractionPayloadSchema.safeParse(envelope.payload);
  return parsed.success ? parsed.data : undefined;
}

export const REVEAL_DESCRIPTOR: InteractionKindDescriptor = {
  kind: REVEAL_KIND,
  schemaVersion: REVEAL_SCHEMA_VERSION,
  feature: REVEAL_FEATURE,
  schema: RevealInteractionPayloadSchema,
};
