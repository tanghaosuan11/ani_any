import { join } from "node:path";
import type { CapabilitySnapshot, ContentModel, DirectionPlan, DirectionPolicy } from "@aniany/contracts";
import { planDirected } from "@aniany/authoring";
import { snapshotDirectionPlan } from "@aniany/debug-core";
import { directionPolicyFor, profileFor } from "./profiles";
import { replayInputsOf } from "./director-replay";
import { replayCompositionForRun } from "./composition-replay";
import { replayCompile } from "./compile-replay";
import { readFrozenRun, readJson, type FrozenRun } from "./frozen-run";
import type { FrozenBaseline } from "./director-baseline";

/** B1 只读对照：同一份输入下比较默认 section 切幕与 contentFamily 分组。 */

export interface PlanLayout {
  scenes: number;
  beats: number;
  singleBeatScenes: number;
  maxSceneBeats: number;
}

export interface GroupingComparison {
  layout: { default: PlanLayout; experiment: PlanLayout };
  /** 默认分组与实验分组之间换幕的 Step 数。 */
  movedSteps: number;
  /** Step 总数一致性检查；不一致说明对照输入不匹配。 */
  beatsAligned: boolean;
}

export interface GroupingPlans {
  default: DirectionPlan;
  experiment: DirectionPlan;
}

export interface CompositionCheck {
  ok: boolean;
  scenes: number;
  findings: number;
  errors: number;
  codes: string[];
  compile: { ok: boolean; error?: string };
  error?: string;
}

export interface B1Row extends GroupingComparison {
  runId: string;
  question: string;
  domain: string;
  /** 默认策略重放与冻结 DirectionPlan 的语义快照是否一致。 */
  replay: "match" | "drift";
  /** manifest 冻结了 Capability/Policy 时为 frozen；旧 baseline 为 reconstructed。 */
  replaySource: "frozen" | "reconstructed";
  recordedScenes: number;
  recordedBeats: number;
  composition: { default: CompositionCheck; experiment: CompositionCheck };
}

export interface B1Report {
  schemaVersion: "director-b1/1";
  runs: B1Row[];
  summary: {
    runs: number;
    replayMatch: number;
    sceneDelta: number;
    singleBeatDelta: number;
    maxSceneBeatsDelta: number;
    movedSteps: number;
    compositionReplay: number;
    compositionSceneDelta: number;
    compositionFindingsDelta: number;
    experimentErrors: number;
    newFindingRuns: number;
    compileReplay: number;
    experimentCompileFailures: number;
  };
}

export function planLayoutOf(plan: DirectionPlan): PlanLayout {
  const sizes = plan.scenes.map((scene) => scene.beats.length);
  return {
    scenes: plan.scenes.length,
    beats: sizes.reduce((sum, size) => sum + size, 0),
    singleBeatScenes: sizes.filter((size) => size === 1).length,
    maxSceneBeats: sizes.length > 0 ? Math.max(...sizes) : 0,
  };
}

function sceneIndexByStep(plan: DirectionPlan): Map<string, number> {
  const result = new Map<string, number>();
  plan.scenes.forEach((scene, index) => {
    for (const beat of scene.beats) result.set(beat.contentStepRef, index);
  });
  return result;
}

export function groupedPlansOf(
  contentModel: ContentModel,
  capability: CapabilitySnapshot,
  policy: DirectionPolicy
): GroupingPlans {
  const input = { contentModel, capability, frame: contentModel.frame, policy };
  return {
    default: planDirected(input).plan,
    experiment: planDirected(input, { sceneGrouping: "contentFamily" }).plan,
  };
}

export function comparePlans(plans: GroupingPlans): GroupingComparison {
  const base = plans.default;
  const experiment = plans.experiment;
  const baseScenes = sceneIndexByStep(base);
  const experimentScenes = sceneIndexByStep(experiment);
  let movedSteps = 0;
  for (const stepRef of new Set([...baseScenes.keys(), ...experimentScenes.keys()])) {
    if (baseScenes.get(stepRef) !== experimentScenes.get(stepRef)) movedSteps++;
  }
  const layout = { default: planLayoutOf(base), experiment: planLayoutOf(experiment) };
  return { layout, movedSteps, beatsAligned: layout.default.beats === layout.experiment.beats };
}

export function compareGrouping(contentModel: ContentModel, capability: CapabilitySnapshot, policy: DirectionPolicy): GroupingComparison {
  return comparePlans(groupedPlansOf(contentModel, capability, policy));
}

async function compositionCheck(run: FrozenRun, plan: DirectionPlan): Promise<CompositionCheck> {
  const result = await replayCompositionForRun(run, plan);
  if (!result.ok || !result.representation) {
    return {
      ok: false,
      scenes: 0,
      findings: 0,
      errors: 0,
      codes: [],
      compile: { ok: false, ...(result.error ? { error: result.error } : {}) },
      ...(result.error ? { error: result.error } : {}),
    };
  }
  const compile = await replayCompile(result.representation, run.meta?.domain);
  return {
    ok: true,
    scenes: result.representation.document.scenes.length,
    findings: result.findings.length,
    errors: result.findings.filter((item) => item.severity === "error").length,
    codes: [...new Set(result.findings.map((item) => item.code))],
    compile: { ok: compile.ok, ...(compile.error ? { error: compile.error } : {}) },
  };
}

function summarize(rows: B1Row[]): B1Report["summary"] {
  const sum = (pick: (row: B1Row) => number) => rows.reduce((total, row) => total + pick(row), 0);
  return {
    runs: rows.length,
    replayMatch: rows.filter((row) => row.replay === "match").length,
    sceneDelta: sum((row) => row.layout.experiment.scenes - row.layout.default.scenes),
    singleBeatDelta: sum((row) => row.layout.experiment.singleBeatScenes - row.layout.default.singleBeatScenes),
    maxSceneBeatsDelta: sum((row) => row.layout.experiment.maxSceneBeats - row.layout.default.maxSceneBeats),
    movedSteps: sum((row) => row.movedSteps),
    compositionReplay: rows.filter((row) => row.composition.default.ok && row.composition.experiment.ok).length,
    compositionSceneDelta: sum((row) => row.composition.experiment.scenes - row.composition.default.scenes),
    compositionFindingsDelta: sum((row) => row.composition.experiment.findings - row.composition.default.findings),
    experimentErrors: sum((row) => row.composition.experiment.errors),
    newFindingRuns: rows.filter((row) =>
      row.composition.experiment.codes.some((code) => !row.composition.default.codes.includes(code))
    ).length,
    compileReplay: rows.filter((row) => row.composition.default.compile.ok && row.composition.experiment.compile.ok).length,
    experimentCompileFailures: rows.filter((row) => !row.composition.experiment.compile.ok).length,
  };
}

function structuralSnapshot(plan: DirectionPlan) {
  // Direction 19 起生产诊断不再包含 ARC；重放只看讲解结构，不把诊断差异算作漂移。
  const { diagnostics: _diagnostics, ...structure } = snapshotDirectionPlan(plan);
  return structure;
}

export async function runB1Experiment(baselineDir: string): Promise<B1Report> {
  const manifest = readJson<FrozenBaseline>(join(baselineDir, "manifest.json"));
  if (!manifest || (manifest.schemaVersion !== "director-baseline/1" && manifest.schemaVersion !== "director-baseline/2")) {
    throw new Error(`${baselineDir} 不是 director-baseline/1 或 /2（缺少 manifest.json）`);
  }
  const rows: B1Row[] = [];
  for (const frozen of manifest.runs) {
    const run = readFrozenRun(baselineDir, frozen.runId);
    const { runDir, meta, contentModel, direction: recorded } = run;
    if (!contentModel) throw new Error(`baseline run 缺少 ContentModel：${frozen.runId}`);
    const replayInputs = frozen.replay ?? replayInputsOf(runDir);
    const profile = profileFor(replayInputs?.domain ?? meta?.domain ?? "general");
    const capability = replayInputs?.capability ?? profile.capabilitySnapshot;
    const policy =
      replayInputs?.policy ??
      directionPolicyFor(profile, meta?.knowledgeConcepts !== undefined ? { knowledgeConcepts: meta.knowledgeConcepts } : {});
    const plans = groupedPlansOf(contentModel, capability, policy);
    const comparison = comparePlans(plans);
    const [defaultComposition, experimentComposition] = await Promise.all([
      compositionCheck(run, plans.default),
      compositionCheck(run, plans.experiment),
    ]);
    const replay =
      recorded && JSON.stringify(structuralSnapshot(recorded)) === JSON.stringify(structuralSnapshot(plans.default)) ? "match" : "drift";
    const recordedLayout = recorded ? planLayoutOf(recorded) : { scenes: 0, beats: 0, singleBeatScenes: 0, maxSceneBeats: 0 };
    rows.push({
      runId: frozen.runId,
      question: meta?.question ?? frozen.question,
      domain: replayInputs?.domain ?? profile.id,
      ...comparison,
      replay,
      replaySource: frozen.replay ? "frozen" : "reconstructed",
      recordedScenes: recordedLayout.scenes,
      recordedBeats: recordedLayout.beats,
      composition: { default: defaultComposition, experiment: experimentComposition },
    });
  }
  return { schemaVersion: "director-b1/1", runs: rows, summary: summarize(rows) };
}
