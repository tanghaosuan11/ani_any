import type {
  ContentModel,
  Diagnostic,
  DirectionPlan,
  FigurePlanBundle,
  FlowPlanBundle,
  SceneRepresentation,
  ScenarioBundle,
} from "@aniany/contracts";

/**
 * Composition 绑定不变量：只读检查 DirectionPlan / SceneRepresentation / 视觉产物之间的引用。
 * 不修数据、不改计划；供审计、回归和 Phase 0 的 Go/No-Go 使用。
 */

export interface CompositionInvariantInput {
  direction: DirectionPlan;
  contentModel?: ContentModel;
  scene?: SceneRepresentation;
  flow?: FlowPlanBundle;
  scenario?: ScenarioBundle;
  figure?: FigurePlanBundle;
}

function issue(
  code: string,
  severity: Diagnostic["severity"],
  message: string,
  targetRef?: string
): Diagnostic {
  return { code, severity, message, ...(targetRef ? { targetRef } : {}) };
}

interface BeatInfo {
  sceneId: string;
  stepRef: string;
  interactions: Set<string>;
  reference: boolean;
  material: boolean;
}

export function validateComposition(input: CompositionInvariantInput): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const beats = new Map<string, BeatInfo>();
  const stepScenes = new Map<string, Set<string>>();
  const interactionIds = new Set<string>();

  for (const scene of input.direction.scenes) {
    for (const beat of scene.beats) {
      beats.set(beat.id, {
        sceneId: scene.id,
        stepRef: beat.contentStepRef,
        interactions: new Set(beat.interactionIntents.map((intent) => intent.id)),
        reference: beat.visual.reference === true,
        material: beat.visual.focus === "material",
      });
      for (const intent of beat.interactionIntents) interactionIds.add(intent.id);
      const scenes = stepScenes.get(beat.contentStepRef) ?? new Set<string>();
      scenes.add(scene.id);
      stepScenes.set(beat.contentStepRef, scenes);
    }
  }

  // Step 应保持原子：一个 Step 的 Beat 不跨 Scene（Flow/Scenario 的首拍锚点依赖它）。
  for (const [stepRef, scenes] of stepScenes) {
    if (scenes.size > 1) {
      diagnostics.push(
        issue(
          "STEP_SPANS_SCENES",
          "warning",
          `Step ${stepRef} 的 Beat 跨 ${scenes.size} 个 Scene（${[...scenes].join(", ")}）`,
          stepRef
        )
      );
    }
  }

  // Reference 与 material 主体会争同一块画布：同一幕不要同时出现。
  for (const scene of input.direction.scenes) {
    const infos = scene.beats.map((beat) => beats.get(beat.id)).filter((info): info is BeatInfo => info !== undefined);
    if (infos.some((info) => info.reference) && infos.some((info) => info.material)) {
      diagnostics.push(
        issue("REFERENCE_MATERIAL_CONFLICT", "warning", `Scene ${scene.id} 同时包含 Reference 与 material 主体`, scene.id)
      );
    }
  }

  // Flow：节点/边引用、节点唯一、Step 有落点。
  const chart = input.flow?.chart;
  if (chart) {
    const nodeIds = new Set<string>();
    for (const node of chart.nodes) {
      if (nodeIds.has(node.id)) diagnostics.push(issue("FLOW_NODE_DUPLICATE", "error", `流程图节点重复：${node.id}`, node.id));
      nodeIds.add(node.id);
      if (!stepScenes.has(node.stepRef)) {
        diagnostics.push(
          issue("FLOW_STEP_MISSING", "error", `流程图节点 ${node.id} 的 Step 没有 Beat：${node.stepRef}`, node.id)
        );
      }
    }
    for (const edge of chart.edges) {
      if (!nodeIds.has(edge.from)) diagnostics.push(issue("FLOW_EDGE_UNKNOWN", "error", `流程图边 ${edge.id} 的起点不存在：${edge.from}`, edge.id));
      if (!nodeIds.has(edge.to)) diagnostics.push(issue("FLOW_EDGE_UNKNOWN", "error", `流程图边 ${edge.id} 的终点不存在：${edge.to}`, edge.id));
    }
  }

  // Scenario：每个 Step 一个面板，Step 必须有 Beat。
  if (input.scenario) {
    const seen = new Set<string>();
    for (const panel of input.scenario.panels) {
      if (seen.has(panel.stepRef)) {
        diagnostics.push(issue("SCENARIO_DUPLICATE_PANEL", "warning", `Step ${panel.stepRef} 有多个情景面板`, panel.stepRef));
      }
      seen.add(panel.stepRef);
      if (!stepScenes.has(panel.stepRef)) {
        diagnostics.push(issue("SCENARIO_STEP_MISSING", "error", `情景面板的 Step 没有 Beat：${panel.stepRef}`, panel.stepRef));
      }
    }
  }

  // Figure：绑定 Beat 必存在；关系端点必须指向本图实体。
  if (input.figure) {
    for (const entry of input.figure.plans) {
      if (entry.beatId && !beats.has(entry.beatId)) {
        diagnostics.push(issue("FIGURE_BEAT_MISSING", "error", `图计划绑定到不存在的 Beat：${entry.beatId}`, entry.beatId));
      }
      const entityIds = new Set(entry.plan.entities.map((entity) => entity.id));
      for (const relation of entry.plan.relations) {
        if (!entityIds.has(relation.from.entity)) {
          diagnostics.push(issue("FIGURE_RELATION_UNKNOWN_ENTITY", "error", `图 ${entry.beatId ?? entry.plan.domain} 的关系 ${relation.id} 起点不存在`, relation.id));
        }
        if (!entityIds.has(relation.to.entity)) {
          diagnostics.push(issue("FIGURE_RELATION_UNKNOWN_ENTITY", "error", `图 ${entry.beatId ?? entry.plan.domain} 的关系 ${relation.id} 终点不存在`, relation.id));
        }
      }
    }
  }

  // SceneRepresentation：节点/Beat/交互绑定必须能解析回 DirectionPlan。
  const contentSteps = new Set((input.contentModel?.steps ?? []).map((step) => step.id));
  if (input.scene) {
    for (const scene of input.scene.document.scenes) {
      for (const beat of scene.beats) {
        if (!beats.has(beat.id)) diagnostics.push(issue("SCENE_BEAT_MISSING", "warning", `Scene ${scene.id} 的 Beat 不在 DirectionPlan：${beat.id}`, beat.id));
      }
      for (const node of scene.nodes) {
        if (node.beatId && !beats.has(node.beatId)) {
          diagnostics.push(issue("NODE_BEAT_MISSING", "warning", `节点 ${node.id} 绑定到不存在的 Beat：${node.beatId}`, node.id));
        }
      }
    }
    for (const node of input.scene.document.ui?.nodes ?? []) {
      if (node.beatId && !beats.has(node.beatId)) {
        diagnostics.push(issue("NODE_BEAT_MISSING", "warning", `UI 节点 ${node.id} 绑定到不存在的 Beat：${node.beatId}`, node.id));
      }
    }
    for (const binding of input.scene.beatBindings) {
      if (binding.teachingStepRef && contentSteps.size > 0 && !contentSteps.has(binding.teachingStepRef)) {
        diagnostics.push(
          issue("BEAT_BINDING_STEP_MISSING", "warning", `Beat ${binding.beatId} 的教学步骤不存在：${binding.teachingStepRef}`, binding.beatId)
        );
      }
    }
    for (const binding of input.scene.nodeBindings) {
      if (binding.beatId && !beats.has(binding.beatId)) {
        diagnostics.push(
          issue("NODE_BINDING_BEAT_MISSING", "warning", `节点 ${binding.nodeId} 绑定到不存在的 Beat：${binding.beatId}`, binding.nodeId)
        );
      }
    }
    for (const binding of input.scene.interactionBindings) {
      if (!interactionIds.has(binding.interactionId)) {
        diagnostics.push(
          issue("INTERACTION_BINDING_MISSING", "warning", `交互绑定 ${binding.interactionId} 在 DirectionPlan 中不存在`, binding.interactionId)
        );
      }
    }
    for (const gap of input.scene.compositionReport.capabilityGaps ?? []) {
      diagnostics.push(issue("COMPOSITION_CAPABILITY_GAP", "warning", `Composition 缺少能力实现：${gap}`, gap));
    }
  }

  return diagnostics;
}
