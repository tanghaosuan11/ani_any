import { PlayableDocumentSchema, PlayableDocumentV3Schema, type AnyPlayableDocument } from "@aniany/contracts";

export function decodePlayable(playable: string): AnyPlayableDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(playable);
  } catch (err) {
    throw new Error(`playable 不是合法 JSON：${err instanceof Error ? err.message : String(err)}`);
  }
  const version = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (version === "playable/3") return PlayableDocumentV3Schema.parse(raw);
  return PlayableDocumentSchema.parse(raw);
}
