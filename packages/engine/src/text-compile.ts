import {
  TEXT_FEATURE,
  TEXT_KIND,
  TEXT_SCHEMA_VERSION,
  validateInteractionEnvelope,
  type Diagnostic,
  type PlayableInteractionEnvelope,
  type SceneDocument,
} from "@aniany/contracts";
import type { FlatTimeline } from "./timeline";

/** 场景级自由文字 → playable 信封；只换算暂停时刻。 */

export interface TextCompileInput {
  document: SceneDocument;
  timeline: FlatTimeline;
}

export interface TextCompileResult {
  interactions: PlayableInteractionEnvelope[];
  diagnostics: Diagnostic[];
}

export function compileTextInteractions(input: TextCompileInput): TextCompileResult {
  const interactions: PlayableInteractionEnvelope[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const scene of input.document.scenes) {
    for (const interaction of scene.interactions ?? []) {
      if (interaction.kind !== "text") continue;
      const beat = input.timeline.beatSpans.find((span) => span.sceneId === scene.id && span.beatId === interaction.pauseBeat);
      if (!beat) {
        diagnostics.push({
          code: "COMPILE_TEXT_BEAT",
          severity: "error",
          message: `自由文字 ${interaction.id} 找不到暂停 beat：${interaction.pauseBeat}`,
          targetRef: interaction.id,
        });
        continue;
      }
      const envelope = {
        id: interaction.id,
        kind: TEXT_KIND,
        schemaVersion: TEXT_SCHEMA_VERSION,
        feature: TEXT_FEATURE,
        payload: {
          pauseAt: beat.end,
          ...(interaction.label ? { label: interaction.label } : {}),
          ...(interaction.placeholder ? { placeholder: interaction.placeholder } : {}),
          ...(interaction.multiline ? { multiline: true } : {}),
          ...(interaction.minLength ? { minLength: interaction.minLength } : {}),
          ...(interaction.maxLength ? { maxLength: interaction.maxLength } : {}),
        },
      };
      const validated = validateInteractionEnvelope(envelope);
      if (!validated.ok) {
        diagnostics.push({ code: "COMPILE_TEXT_INVALID", severity: "error", message: validated.error, targetRef: interaction.id });
        continue;
      }
      interactions.push(validated.interaction);
    }
  }
  return { interactions, diagnostics };
}
