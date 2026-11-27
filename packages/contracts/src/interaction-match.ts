import { z } from "zod";
import type { InteractionKindDescriptor } from "./interaction";

/** match：把左侧条目配对到右侧目标；提交时比较整张映射。 */

export const MATCH_KIND = "match";
export const MATCH_SCHEMA_VERSION = "match/1";
export const MATCH_FEATURE = "interaction.match";

export const MatchItemSchema = z.object({ id: z.string().min(1), label: z.string().min(1) });
export const MatchTargetSchema = z.object({ id: z.string().min(1), label: z.string().min(1) });
export const MatchMappingSchema = z.record(z.string(), z.string());

export const MatchInteractionPayloadSchema = z.object({
  items: z.array(MatchItemSchema).min(2),
  targets: z.array(MatchTargetSchema).min(1),
  /** itemId → targetId；judgment 要求整张映射完全一致。 */
  correct: MatchMappingSchema,
  pauseAt: z.number().min(0),
  label: z.string().optional(),
});
export type MatchInteractionPayload = z.infer<typeof MatchInteractionPayloadSchema>;

export function matchPayload(envelope: { kind: string; payload: Record<string, unknown> }): MatchInteractionPayload | undefined {
  if (envelope.kind !== MATCH_KIND) return undefined;
  const parsed = MatchInteractionPayloadSchema.safeParse(envelope.payload);
  return parsed.success ? parsed.data : undefined;
}

export const MATCH_DESCRIPTOR: InteractionKindDescriptor = {
  kind: MATCH_KIND,
  schemaVersion: MATCH_SCHEMA_VERSION,
  feature: MATCH_FEATURE,
  schema: MatchInteractionPayloadSchema,
};
