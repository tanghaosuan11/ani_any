import { z } from "zod";
import type { AnySchema } from "./schema";

/**
 * 交互信封：compile 只产出已注册的 kind，payload 由该 kind 的 schema 校验。
 * 新增 pattern 只升 kind 的 schemaVersion，不升 playable 主版本。
 */

export const PlayableInteractionEnvelopeSchema = z.object({
  id: z.string().min(1),
  /** 已注册的 pattern id（如 choice / slider）。 */
  kind: z.string().min(1),
  /** 该 kind 合同的版本（如 choice/1）。 */
  schemaVersion: z.string().min(1),
  /** 播放端特性名（如 interaction.choice）。 */
  feature: z.string().min(1),
  /** 该 kind 自己的数据；形状由 descriptor.schema 决定。 */
  payload: z.record(z.string(), z.unknown()),
});
export type PlayableInteractionEnvelope = z.infer<typeof PlayableInteractionEnvelopeSchema>;

export interface InteractionKindDescriptor {
  kind: string;
  schemaVersion: string;
  feature: string;
  schema: AnySchema;
}

export interface InteractionRegistry {
  readonly descriptors: readonly InteractionKindDescriptor[];
  find(kind: string): InteractionKindDescriptor | undefined;
  validate(envelope: unknown): { ok: true; interaction: PlayableInteractionEnvelope } | { ok: false; error: string };
}

export function createInteractionRegistry(descriptors: readonly InteractionKindDescriptor[]): InteractionRegistry {
  const byKind = new Map(descriptors.map((descriptor) => [descriptor.kind, descriptor]));
  return {
    descriptors,
    find(kind) {
      return byKind.get(kind);
    },
    validate(envelope) {
      const parsed = PlayableInteractionEnvelopeSchema.safeParse(envelope);
      if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "交互信封不合法" };
      const { kind, schemaVersion, feature, payload } = parsed.data;
      const descriptor = byKind.get(kind);
      if (!descriptor) return { ok: false, error: `未注册的交互类型：${kind}` };
      if (descriptor.schemaVersion !== schemaVersion) {
        return { ok: false, error: `交互 ${kind} 的 schemaVersion 不匹配：期望 ${descriptor.schemaVersion}，收到 ${schemaVersion}` };
      }
      if (descriptor.feature !== feature) {
        return { ok: false, error: `交互 ${kind} 的 feature 不匹配：期望 ${descriptor.feature}，收到 ${feature}` };
      }
      try {
        descriptor.schema.parse(payload);
      } catch (err) {
        return { ok: false, error: `交互 ${kind} 的 payload 不合法：${err instanceof Error ? err.message : String(err)}` };
      }
      return { ok: true, interaction: parsed.data };
    },
  };
}


