import type {
  ContentModel,
  CoverageReport,
  CoverageStep,
  DirectionPlan,
  Diagnostic,
  LessonScript,
  SceneRepresentation,
} from "@aniany/contracts";
import { directionPlanFromLessonScript } from "./lesson-adapters";

/**
 * coverage 横向能力。
 *
 * 追踪 contentStep → beat → node → semanticRef；有 error 时 status = fail。
 * 只报告：不改动被验证产物，也不阻断阶段；是否据此拒绝发布由发布方决定。
 *
 * 合法的语义引用 = 实体 ∪ 主张 ∪ 步骤 ∪ 关系（与 composition 的实际绑定一致：没有实体可绑的讲解节点绑到步骤上）。
 * 导演在 DirectionPlan.omittedSteps 里声明的步骤是故意不讲，只给 info，不算漏讲。
 */

/** 兼容别名：报告的具体类型由 contracts 的 schema 推导。 */
export type CoverageReportConcrete = CoverageReport;

const COVERAGE_SCHEMA_VERSION = "coverage/1" as const;

export function evaluateLessonCoverage(
  lessonScript: LessonScript,
  sceneRepresentation: SceneRepresentation,
  contentModel: ContentModel
): CoverageReportConcrete {
  return evaluateCoverage(directionPlanFromLessonScript(lessonScript), sceneRepresentation, contentModel);
}

export function evaluateCoverage(
  directionPlan: DirectionPlan,
  sceneRepresentation: SceneRepresentation,
  contentModel: ContentModel
): CoverageReportConcrete {
  const stepIds = new Set((contentModel.steps ?? []).map((s) => s.id));
  const semanticIds = new Set([
    ...contentModel.entities.map((e) => e.id),
    ...contentModel.claims.map((c) => c.id),
    ...stepIds,
    ...contentModel.relations.map((r) => r.id),
  ]);
  const omitted = new Map((directionPlan.omittedSteps ?? []).map((o) => [o.stepRef, o.reason]));

  const beatsById = new Map<string, DirectionPlan["scenes"][number]["beats"][number]>();
  for (const scene of directionPlan.scenes) {
    for (const beat of scene.beats) beatsById.set(beat.id, beat);
  }

  const beatBindingByBeat = new Map(sceneRepresentation.beatBindings.map((b) => [b.beatId, b]));

  // node → beatId（NodeBinding.beatId）与 node → semanticRef。
  const nodeIdsByBeat = new Map<string, string[]>();
  const nodeSemanticRefs = new Map<string, string>();
  for (const binding of sceneRepresentation.nodeBindings) {
    nodeSemanticRefs.set(binding.nodeId, binding.semanticRef);
    if (binding.beatId) {
      const list = nodeIdsByBeat.get(binding.beatId) ?? [];
      list.push(binding.nodeId);
      nodeIdsByBeat.set(binding.beatId, list);
    }
  }

  const diagnostics: Diagnostic[] = [];
  const steps: CoverageStep[] = [];
  const unmatchedBeats: string[] = [];
  const unresolvedNodes: string[] = [];

  // 1. 每个 step 是否有 beat 覆盖，并追踪 beat → node → semanticRef。
  for (const step of contentModel.steps ?? []) {
    const coveringBeats: string[] = [];
    const coveringNodes: string[] = [];
    const semanticRefs = new Set<string>();
    for (const [beatId, beat] of beatsById) {
      if (beat.contentStepRef === step.id) {
        coveringBeats.push(beatId);
        for (const ref of beat.semanticRefs) semanticRefs.add(ref);
        for (const nodeId of nodeIdsByBeat.get(beatId) ?? []) {
          coveringNodes.push(nodeId);
          const semanticRef = nodeSemanticRefs.get(nodeId);
          if (semanticRef) semanticRefs.add(semanticRef);
        }
      }
    }
    steps.push({ stepRef: step.id, beats: coveringBeats, nodes: coveringNodes, semanticRefs: [...semanticRefs] });
    if (coveringBeats.length === 0 && omitted.has(step.id)) {
      diagnostics.push({
        code: "COVERAGE_OMITTED_STEP",
        severity: "info",
        message: `内容步骤 ${step.id} 按导演策略不讲（${omitted.get(step.id)}）`,
        targetRef: step.id,
      });
    } else if (coveringBeats.length === 0) {
      diagnostics.push({
        code: "COVERAGE_MISSING_STEP",
        severity: "error",
        message: `内容步骤 ${step.id} 没有任何 beat 覆盖`,
        targetRef: step.id,
      });
    }
  }

  // 2. beat 引用不存在的 step。
  for (const beat of beatsById.values()) {
    if (beat.contentStepRef && !stepIds.has(beat.contentStepRef)) {
      unmatchedBeats.push(beat.id);
      diagnostics.push({
        code: "COVERAGE_UNMATCHED_BEAT",
        severity: "error",
        message: `beat ${beat.id} 引用了不存在的 step ${beat.contentStepRef}`,
        targetRef: beat.id,
      });
    }
  }

  // 3. node 的语义引用是否可解析。
  for (const [nodeId, semanticRef] of nodeSemanticRefs) {
    if (!semanticIds.has(semanticRef)) {
      unresolvedNodes.push(nodeId);
      diagnostics.push({
        code: "COVERAGE_UNRESOLVED_NODE",
        severity: "error",
        message: `node ${nodeId} 绑定到未声明的语义引用 ${semanticRef}`,
        targetRef: nodeId,
      });
    }
  }

  // 4. 被 beat 覆盖但 beat 没有 beatBinding。
  for (const step of steps) {
    for (const beatId of step.beats) {
      if (!beatBindingByBeat.has(beatId)) {
        diagnostics.push({
          code: "COVERAGE_UNBOUND_BEAT",
          severity: "error",
          message: `beat ${beatId} 没有对应的 beatBinding`,
          targetRef: beatId,
        });
      }
    }
  }

  const hasError = diagnostics.some((d) => d.severity === "error");

  return {
    schemaVersion: COVERAGE_SCHEMA_VERSION,
    status: hasError ? "fail" : "pass",
    diagnostics,
    coverage: { steps, unmatchedBeats, unresolvedNodes },
  };
}
