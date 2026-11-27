import {
  FILL_FEATURE,
  FILL_KIND,
  FILL_SCHEMA_VERSION,
  validateInteractionEnvelope,
  type Diagnostic,
  type PlayableInteractionEnvelope,
  type SceneDocument,
} from "@aniany/contracts";
import type { FlatTimeline } from "./timeline";

/** 场景级 fill → playable 信封；只换算暂停时刻，不依赖几何。 */

export interface FillCompileInput {
  document: SceneDocument;
  timeline: FlatTimeline;
}

export interface FillCompileResult {
  interactions: PlayableInteractionEnvelope[];
  diagnostics: Diagnostic[];
}

export function compileFillInteractions(input: FillCompileInput): FillCompileResult {
  const interactions: PlayableInteractionEnvelope[] = [];
  const diagnostics: Diagnostic[] = [];

  for (const scene of input.document.scenes) {
    for (const interaction of scene.interactions ?? []) {
      if (interaction.kind !== "fill") continue;
      const beat = input.timeline.beatSpans.find((span) => span.sceneId === scene.id && span.beatId === interaction.pauseBeat);
      if (!beat) {
        diagnostics.push({
          code: "COMPILE_FILL_BEAT",
          severity: "error",
          message: `填空题 ${interaction.id} 找不到暂停 beat：${interaction.pauseBeat}`,
          targetRef: interaction.id,
        });
        continue;
      }
      const envelope = {
        id: interaction.id,
        kind: FILL_KIND,
        schemaVersion: FILL_SCHEMA_VERSION,
        feature: FILL_FEATURE,
        payload:
          "blanks" in interaction
            ? {
                blanks: interaction.blanks,
                pauseAt: beat.end,
                ...(interaction.label ? { label: interaction.label } : {}),
                ...(interaction.scoring ? { scoring: interaction.scoring } : {}),
              }
            : {
                input: interaction.input,
                answers: interaction.answers,
                ...(interaction.tolerance !== undefined ? { tolerance: interaction.tolerance } : {}),
                pauseAt: beat.end,
                ...(interaction.label ? { label: interaction.label } : {}),
                ...(interaction.unit ? { unit: interaction.unit } : {}),
                ...(interaction.keypad ? { keypad: interaction.keypad } : {}),
              },
      };
      const validated = validateInteractionEnvelope(envelope);
      if (!validated.ok) {
        diagnostics.push({ code: "COMPILE_FILL_INVALID", severity: "error", message: validated.error, targetRef: interaction.id });
        continue;
      }
      interactions.push(validated.interaction);
    }
  }

  return { interactions, diagnostics };
}
