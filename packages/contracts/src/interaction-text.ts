import { z } from "zod";
import type { InteractionKindDescriptor } from "./interaction";

/** text：自由文字输入（不强判对错）；各平台叠原生输入框。 */

export const TEXT_KIND = "text";
export const TEXT_SCHEMA_VERSION = "text/1";
export const TEXT_FEATURE = "interaction.text";

export const TextInteractionPayloadSchema = z.object({
  /** 输入框上方的提示（由 composition 给）。 */
  label: z.string().optional(),
  placeholder: z.string().optional(),
  /** true = 多行文本框。 */
  multiline: z.boolean().optional(),
  minLength: z.number().int().positive().optional(),
  maxLength: z.number().int().positive().optional(),
  /** 到此时间点暂停等作答。 */
  pauseAt: z.number().min(0),
});
export type TextInteractionPayload = z.infer<typeof TextInteractionPayloadSchema>;

export function textPayload(envelope: { kind: string; payload: Record<string, unknown> }): TextInteractionPayload | undefined {
  if (envelope.kind !== TEXT_KIND) return undefined;
  const parsed = TextInteractionPayloadSchema.safeParse(envelope.payload);
  return parsed.success ? parsed.data : undefined;
}

export const TEXT_DESCRIPTOR: InteractionKindDescriptor = {
  kind: TEXT_KIND,
  schemaVersion: TEXT_SCHEMA_VERSION,
  feature: TEXT_FEATURE,
  schema: TextInteractionPayloadSchema,
};
