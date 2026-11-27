import type {
  ContentModel,
  DirectionPlan,
  SceneRepresentation,
} from "@aniany/contracts";
import type { Change } from "./payload-diff";

/**
 * 语义快照与 Diff：只保留跨阶段有意义的事实（Step/Beat/Scene/能力/绑定），
 * 忽略生成 ID 的序号、字段顺序和无意义对象包装。只读工具，不进入生产流水线。
 */

export interface ContentModelSnapshot {
  id: string;
  kind: ContentModel["kind"];
  frame: { intent: string; contentKind: string };
  steps: Array<{
    id: string;
    kind?: string;
    section?: string;
    description?: string;
    formula?: string;
    claimRefs: string[];
    relationRefs: string[];
  }>;
  claims: string[];
  relations: Array<{ id: string; kind?: string; fromRef?: string; toRef?: string }>;
  sections: Array<{ id: string; title: string }>;
  material: string[];
}

export interface DirectionPlanSnapshot {
  id: string;
  scenes: Array<{
    id: string;
    role: string;
    beats: Array<{
      id: string;
      stepRef: string;
      narration: string;
      claimRefs: string[];
      semanticRefs: string[];
      capabilities: string[];
      focus?: string;
      reference?: boolean;
      salience?: string;
      interactions: Array<{ purpose: string; action: string; capabilities: string[] }>;
    }>;
  }>;
  omittedSteps: Array<{ stepRef: string; reason: string }>;
  diagnostics: Array<{ code: string; severity: string; targetRef?: string }>;
}

export interface SceneRepresentationSnapshot {
  id: string;
  scenes: Array<{
    id: string;
    layout: { template?: string; region?: string };
    nodes: Array<{ id: string; componentType: string; beatId?: string; region?: string }>;
    beats: Array<{ id: string; narration: string }>;
    interactions: Array<{ id: string; kind: string; trigger?: string; targets?: string[] }>;
  }>;
  uiNodes: Array<{ id: string; componentType: string; beatId?: string }>;
  bindings: {
    beat: Array<{ beatId: string; teachingStepRef?: string; stateRef?: string }>;
    node: Array<{ nodeId: string; semanticRef: string; beatId?: string }>;
    interaction: Array<{ interactionId: string; interactionPlanRef?: string }>;
  };
  capabilityGaps: string[];
  selectionNotes: string[];
}

export function snapshotContentModel(model: ContentModel): ContentModelSnapshot {
  return {
    id: model.id,
    kind: model.kind,
    frame: { intent: model.frame.intent, contentKind: model.frame.contentKind },
    steps: (model.steps ?? []).map((step) => ({
      id: step.id,
      ...(step.kind ? { kind: step.kind } : {}),
      ...(step.section ? { section: step.section } : {}),
      ...(step.description ? { description: step.description } : {}),
      ...(step.formula ? { formula: step.formula } : {}),
      claimRefs: [...(step.claimRefs ?? [])],
      relationRefs: [...(step.relationRefs ?? [])],
    })),
    claims: (model.claims ?? []).map((claim) => claim.id),
    relations: (model.relations ?? []).map((relation) => ({
      id: relation.id,
      ...(relation.kind ? { kind: relation.kind } : {}),
      ...(relation.fromRef ? { fromRef: relation.fromRef } : {}),
      ...(relation.toRef ? { toRef: relation.toRef } : {}),
    })),
    sections: (model.sections ?? []).map((section) => ({ id: section.id, title: section.title })),
    material: (model.material ?? []).map((block) => block.id),
  };
}

export function snapshotDirectionPlan(plan: DirectionPlan): DirectionPlanSnapshot {
  return {
    id: plan.id,
    scenes: plan.scenes.map((scene) => ({
      id: scene.id,
      role: scene.role,
      beats: scene.beats.map((beat) => ({
        id: beat.id,
        stepRef: beat.contentStepRef,
        narration: beat.narration.text,
        claimRefs: [...beat.narration.claimRefs],
        semanticRefs: [...beat.semanticRefs],
        capabilities: [...beat.visual.requiredCapabilities],
        ...(beat.visual.focus ? { focus: beat.visual.focus } : {}),
        ...(beat.visual.reference ? { reference: true } : {}),
        ...(beat.visual.salience ? { salience: beat.visual.salience } : {}),
        interactions: beat.interactionIntents.map((intent) => ({
          purpose: intent.purpose,
          action: intent.learnerAction,
          capabilities: [...intent.requiredCapabilities],
        })),
      })),
    })),
    omittedSteps: (plan.omittedSteps ?? []).map((step) => ({ stepRef: step.stepRef, reason: step.reason })),
    diagnostics: (plan.diagnostics ?? []).map((item) => ({
      code: item.code,
      severity: item.severity,
      ...(item.targetRef ? { targetRef: item.targetRef } : {}),
    })),
  };
}

export function snapshotSceneRepresentation(representation: SceneRepresentation): SceneRepresentationSnapshot {
  const document = representation.document;
  return {
    id: representation.id,
    scenes: document.scenes.map((scene) => ({
      id: scene.id,
      layout: {
        ...(scene.layout.template ? { template: scene.layout.template } : {}),
        ...(scene.layout.region ? { region: scene.layout.region } : {}),
      },
      nodes: scene.nodes.map((node) => ({
        id: node.id,
        componentType: node.componentType,
        ...(node.beatId ? { beatId: node.beatId } : {}),
        ...(node.layoutIntent?.region ? { region: node.layoutIntent.region } : {}),
      })),
      beats: scene.beats.map((beat) => ({ id: beat.id, narration: beat.narration.text })),
      interactions: (scene.interactions ?? []).map((interaction) => ({
        id: interaction.id,
        kind: interaction.kind,
        ...("trigger" in interaction && typeof interaction.trigger === "string" ? { trigger: interaction.trigger } : {}),
        ...("targets" in interaction && Array.isArray(interaction.targets) ? { targets: interaction.targets.map(String) } : {}),
      })),
    })),
    uiNodes: (document.ui?.nodes ?? []).map((node) => ({
      id: node.id,
      componentType: node.componentType,
      ...(node.beatId ? { beatId: node.beatId } : {}),
    })),
    bindings: {
      beat: representation.beatBindings.map((binding) => ({
        beatId: binding.beatId,
        ...(binding.teachingStepRef ? { teachingStepRef: binding.teachingStepRef } : {}),
        ...(binding.stateRef ? { stateRef: binding.stateRef } : {}),
      })),
      node: representation.nodeBindings.map((binding) => ({
        nodeId: binding.nodeId,
        semanticRef: binding.semanticRef,
        ...(binding.beatId ? { beatId: binding.beatId } : {}),
      })),
      interaction: representation.interactionBindings.map((binding) => ({
        interactionId: binding.interactionId,
        ...(binding.interactionPlanRef ? { interactionPlanRef: binding.interactionPlanRef } : {}),
      })),
    },
    capabilityGaps: [...(representation.compositionReport.capabilityGaps ?? [])],
    selectionNotes: [...(representation.compositionReport.selectionNotes ?? [])],
  };
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    const text = JSON.stringify(value);
    return text.length > 200 ? `${text.slice(0, 200)}…` : text;
  } catch {
    return String(value);
  }
}

function isIdObject(value: unknown): value is { id: string } {
  return typeof value === "object" && value !== null && !Array.isArray(value) && typeof (value as { id?: unknown }).id === "string";
}

/**
 * 语义 Diff：对象数组按 id 对齐（不按索引），基本类型数组按集合比较。
 * 输出 path 尽量带 id（如 `scenes[scene-2].beats[beat-x].claimRefs`）。
 */
export function diffSnapshots(before: unknown, after: unknown, path = "", out: Change[] = []): Change[] {
  if (before === after) return out;

  if (Array.isArray(before) && Array.isArray(after)) {
    if (before.length > 0 && after.length > 0 && before.every(isIdObject) && after.every(isIdObject)) {
      const left = new Map(before.map((item) => [item.id, item]));
      const right = new Map(after.map((item) => [item.id, item]));
      const ids = [...new Set([...left.keys(), ...right.keys()])];
      for (const id of ids) {
        const a = left.get(id);
        const b = right.get(id);
        const child = path ? `${path}[${id}]` : `[${id}]`;
        if (!a) out.push({ path: child, kind: "added", after: textOf(b) });
        else if (!b) out.push({ path: child, kind: "removed", before: textOf(a) });
        else diffSnapshots(a, b, child, out);
      }
      return out;
    }

    const primitive = (values: unknown[]): boolean => values.every((value) => typeof value !== "object" || value === null);
    if (primitive(before) && primitive(after)) {
      const left = new Set(before.map(textOf));
      const right = new Set(after.map(textOf));
      const added = [...right].filter((value) => !left.has(value));
      const removed = [...left].filter((value) => !right.has(value));
      if (added.length > 0 || removed.length > 0) {
        out.push({ path: `${path}[]`, kind: "changed", before: removed.join(", "), after: added.join(", ") });
      }
      return out;
    }

    const length = Math.max(before.length, after.length);
    for (let index = 0; index < length; index++) {
      diffSnapshots(before[index], after[index], `${path}[${index}]`, out);
    }
    return out;
  }

  if (typeof before === "object" && before !== null && typeof after === "object" && after !== null && !Array.isArray(before) && !Array.isArray(after)) {
    const left = before as Record<string, unknown>;
    const right = after as Record<string, unknown>;
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
      diffSnapshots(left[key], right[key], path ? `${path}.${key}` : key, out);
    }
    return out;
  }

  out.push({
    path: path || "(snapshot)",
    kind: before === undefined ? "added" : after === undefined ? "removed" : "changed",
    ...(before !== undefined ? { before: textOf(before) } : {}),
    ...(after !== undefined ? { after: textOf(after) } : {}),
  });
  return out;
}


export interface BaselineRow {
  runId: string;
  contentSnapshot?: unknown;
  directionSnapshot?: unknown;
  sceneSnapshot?: unknown;
}

export interface BaselineRunDiff {
  runId: string;
  changes: Change[];
}

/** 按 runId 对齐两份 baseline 快照，分别 diff ContentModel / DirectionPlan / SceneRepresentation。 */
export function diffBaselineRows(before: readonly BaselineRow[], after: readonly BaselineRow[]): BaselineRunDiff[] {
  const left = new Map(before.map((row) => [row.runId, row]));
  const right = new Map(after.map((row) => [row.runId, row]));
  const diffs: BaselineRunDiff[] = [];
  for (const runId of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    const a = left.get(runId);
    const b = right.get(runId);
    const changes: Change[] = [];
    if (!a) changes.push({ path: "(run)", kind: "added", after: runId });
    else if (!b) changes.push({ path: "(run)", kind: "removed", before: runId });
    else {
      diffSnapshots(a.contentSnapshot, b.contentSnapshot, "content", changes);
      diffSnapshots(a.directionSnapshot, b.directionSnapshot, "direction", changes);
      diffSnapshots(a.sceneSnapshot, b.sceneSnapshot, "scene", changes);
    }
    if (changes.length > 0) diffs.push({ runId, changes });
  }
  return diffs;
}
