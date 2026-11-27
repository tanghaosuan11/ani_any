import {
  DRAG_FEATURE,
  DRAG_KIND,
  DRAG_SCHEMA_VERSION,
  MATCH_FEATURE,
  MATCH_KIND,
  MATCH_SCHEMA_VERSION,
  validateInteractionEnvelope,
  type Diagnostic,
  type PlayableInteractionEnvelope,
  type SceneDocument,
} from "@aniany/contracts";
import type { FlatTimeline } from "./timeline";

/** 场景级配对 / 拖拽 → playable 信封；只换算暂停时刻并校验映射完整性。 */

export interface AssignmentCompileInput {
  document: SceneDocument;
  timeline: FlatTimeline;
}

export interface AssignmentCompileResult {
  interactions: PlayableInteractionEnvelope[];
  diagnostics: Diagnostic[];
}

export function compileAssignmentInteractions(input: AssignmentCompileInput): AssignmentCompileResult {
  const interactions: PlayableInteractionEnvelope[] = [];
  const diagnostics: Diagnostic[] = [];

  for (const scene of input.document.scenes) {
    for (const interaction of scene.interactions ?? []) {
      if (interaction.kind !== "match" && interaction.kind !== "drag") continue;
      const kind = interaction.kind;
      const beat = input.timeline.beatSpans.find((span) => span.sceneId === scene.id && span.beatId === interaction.pauseBeat);
      if (!beat) {
        diagnostics.push({
          code: kind === "drag" ? "COMPILE_DRAG_BEAT" : "COMPILE_MATCH_BEAT",
          severity: "error",
          message: `配对题 ${interaction.id} 找不到暂停 beat：${interaction.pauseBeat}`,
          targetRef: interaction.id,
        });
        continue;
      }
      const itemIds = new Set(interaction.items.map((item) => item.id));
      const targetIds = new Set(interaction.targets.map((target) => target.id));
      const missing = [...itemIds].filter((id) => interaction.correct[id] === undefined);
      const unknownTarget = Object.entries(interaction.correct).find(([, target]) => !targetIds.has(target));
      if (missing.length > 0 || unknownTarget) {
        diagnostics.push({
          code: kind === "drag" ? "COMPILE_DRAG_ANSWERS" : "COMPILE_MATCH_ANSWERS",
          severity: "error",
          message:
            missing.length > 0
              ? `配对题 ${interaction.id} 缺少条目答案：${missing.join(", ")}`
              : `配对题 ${interaction.id} 的目标不存在：${unknownTarget?.[1]}`,
          targetRef: interaction.id,
        });
        continue;
      }
      const envelope = {
        id: interaction.id,
        kind,
        schemaVersion: kind === "drag" ? DRAG_SCHEMA_VERSION : MATCH_SCHEMA_VERSION,
        feature: kind === "drag" ? DRAG_FEATURE : MATCH_FEATURE,
        payload: {
          items: interaction.items,
          targets: interaction.targets,
          correct: interaction.correct,
          pauseAt: beat.end,
          ...(interaction.label ? { label: interaction.label } : {}),
        },
      };
      const validated = validateInteractionEnvelope(envelope);
      if (!validated.ok) {
        diagnostics.push({
          code: kind === "drag" ? "COMPILE_DRAG_INVALID" : "COMPILE_MATCH_INVALID",
          severity: "error",
          message: validated.error,
          targetRef: interaction.id,
        });
        continue;
      }
      interactions.push(validated.interaction);
    }
  }

  return { interactions, diagnostics };
}
