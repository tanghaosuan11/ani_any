import {
  scenarioColumnPartOf,
  scenarioPartNames,
  scenarioPartOf,
  type Diagnostic,
  type LessonBeat,
  type ScenarioMaterial,
  type ScenarioMaterialStatus,
  type ScenarioTone,
  type ScenarioVisual,
  type SceneDocument,
} from "@aniany/contracts";

/**
 * ScenarioMaterial 的浮层编排：一个画布/面板 → 一个 overlay 节点 + 按 Beat 出现的子部件。
 *
 * v1 只使用第一个 canvas；没有 canvas 时只使用第一个 panel。其余物料报告后忽略。
 */

type PartChange = NonNullable<SceneDocument["scenes"][number]["beats"][number]["partChanges"]>[number];

export interface ScenarioChoreography {
  nodeId: string;
  nodeBeatId: string;
  props: Record<string, unknown>;
  partChanges: Map<string, PartChange[]>;
  diagnostics: Diagnostic[];
}

function toneOf(status: ScenarioMaterialStatus | undefined): ScenarioTone | undefined {
  switch (status) {
    case "positive":
      return "success";
    case "warning":
      return "warn";
    case "negative":
    case "blocked":
      return "error";
    case "neutral":
      return "neutral";
    default:
      return undefined;
  }
}

function componentVisual(material: ScenarioMaterial["panels"][number]["visual"]): ScenarioVisual {
  return {
    columns: material.groups.map((group) => ({
      id: group.id,
      ...(group.title ? { title: group.title } : {}),
      entities: [...group.entityRefs],
    })),
    entities: material.entities.map((entity) => {
      const tone = toneOf(entity.status);
      return { id: entity.id, kind: entity.kind, label: entity.label, ...(tone ? { tone } : {}) };
    }),
    ...(material.tags
      ? {
          tags: material.tags.map((tag) => {
            const tone = toneOf(tag.status);
            return { id: tag.id, entity: tag.entity, text: tag.text, ...(tone ? { tone } : {}) };
          }),
        }
      : {}),
    ...(material.relations
      ? {
          relations: material.relations.map((relation) => {
            const tone = toneOf(relation.status);
            return {
              id: relation.id,
              from: relation.from,
              to: relation.to,
              ...(relation.label ? { label: relation.label } : {}),
              ...(tone ? { tone } : {}),
              ...(relation.blocked !== undefined ? { blocked: relation.blocked } : {}),
            };
          }),
        }
      : {}),
    ...(material.marks ? { marks: material.marks.map((mark) => ({ ...mark })) } : {}),
  };
}

function beatsByStep(beats: readonly LessonBeat[]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const beat of beats) {
    const ids = result.get(beat.stepRef) ?? [];
    ids.push(beat.id);
    result.set(beat.stepRef, ids);
  }
  return result;
}

export function planScenarioChoreography(
  material: ScenarioMaterial,
  beats: readonly LessonBeat[],
  nodeId: string
): ScenarioChoreography | undefined {
  const diagnostics: Diagnostic[] = [];
  const beatIds = new Set(beats.map((beat) => beat.id));
  const byStep = beatsByStep(beats);
  const beatOf = (stepRef: string | undefined, beatRef: string | undefined): string | undefined => {
    if (beatRef && beatIds.has(beatRef)) return beatRef;
    if (!stepRef) return undefined;
    return (byStep.get(stepRef) ?? [])[0];
  };

  const touches = (candidate: { stepRef?: string; beatRef?: string }) =>
    Boolean((candidate.beatRef && beatIds.has(candidate.beatRef)) || (candidate.stepRef && byStep.has(candidate.stepRef)));
  const touchingCanvases = (material.canvases ?? []).filter((candidate) => candidate.steps.some(touches));
  const touchingPanels = material.panels.filter(touches);
  const canvas = touchingCanvases[0];
  const panel = touchingPanels[0] ?? material.panels[0];
  const source = canvas
    ? { visual: canvas.visual, steps: canvas.steps.map((step) => ({ ...step })) }
    : panel
      ? { visual: panel.visual, steps: [{ stepRef: panel.stepRef, beatRef: panel.beatRef, addedRefs: panel.addedRefs }] }
      : undefined;
  if (!source) return undefined;

  if (touchingCanvases.length > 1) {
    diagnostics.push({
      code: "SCENARIO_EXTRA_CANVAS",
      severity: "info",
      message: `本幕命中 ${touchingCanvases.length} 张画布；v1 只使用第一张`,
    });
  }
  if (!canvas && touchingPanels.length > 1) {
    diagnostics.push({
      code: "SCENARIO_EXTRA_PANEL",
      severity: "info",
      message: `本幕命中 ${touchingPanels.length} 个面板；v1 只使用第一个`,
    });
  }

  const visual = componentVisual(source.visual);
  const parts = scenarioPartNames(visual);
  const nodeBeatId = source.steps.map((step) => beatOf(step.stepRef, step.beatRef)).find((id): id is string => id !== undefined);
  if (!nodeBeatId) {
    diagnostics.push({
      code: "SCENARIO_NO_BEAT",
      severity: "warning",
      message: "ScenarioMaterial 没有可用的 Beat，跳过浮层",
    });
    return undefined;
  }

  const partChanges = new Map<string, PartChange[]>();
  const shown = new Set<string>();
  const show = (beatId: string, part: string) => {
    if (!part || shown.has(part)) return;
    shown.add(part);
    const changes = partChanges.get(beatId) ?? [];
    changes.push({ part: `${nodeId}#${part}`, action: "show", sentence: 0, group: 0 });
    partChanges.set(beatId, changes);
  };

  const firstChanges: PartChange[] = parts.map((part) => ({ part: `${nodeId}#${part}`, action: "hide", sentence: 0, group: 0 }));
  partChanges.set(nodeBeatId, firstChanges);

  for (const step of source.steps) {
    const beatId = beatOf(step.stepRef, step.beatRef);
    if (!beatId) {
      diagnostics.push({
        code: "SCENARIO_STEP_NO_BEAT",
        severity: "warning",
        message: `情景步骤 ${step.stepRef ?? "(无 stepRef)"} 没有可用 Beat，已跳过`,
      });
      continue;
    }
    for (const elementId of step.addedRefs) {
      const column = scenarioColumnPartOf(visual, elementId);
      if (column) show(beatId, column);
      const part = scenarioPartOf(visual, elementId);
      if (part) show(beatId, part);
    }
  }

  return {
    nodeId,
    nodeBeatId,
    props: visual as unknown as Record<string, unknown>,
    partChanges,
    diagnostics,
  };
}
