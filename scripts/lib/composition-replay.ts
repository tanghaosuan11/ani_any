import type {
  ContentModel,
  Diagnostic,
  DirectionPlan,
  FigurePlanBundle,
  FlowPlanBundle,
  PatternId,
  SceneRepresentation,
  ScenarioBundle,
} from "@aniany/contracts";
import { defineCompositionStage } from "@aniany/authoring";
import { validateComposition } from "@aniany/debug-core";
import { profileFor } from "./profiles";
import { readPayload, type FrozenRun } from "./frozen-run";

/** 只读重放 Composition：用冻结的上游产物组合给定 DirectionPlan，不写 run。 */

export interface CompositionReplayInput {
  direction: DirectionPlan;
  contentModel: ContentModel;
  domain?: string;
  figurePlans?: FigurePlanBundle;
  scenarios?: ScenarioBundle;
  flowPlan?: FlowPlanBundle;
}

export interface CompositionReplayResult {
  ok: boolean;
  representation?: SceneRepresentation;
  findings: Diagnostic[];
  error?: string;
}

export async function replayComposition(input: CompositionReplayInput): Promise<CompositionReplayResult> {
  const profile = profileFor(input.domain ?? "general");
  const patterns: PatternId[] = [];
  const stage = defineCompositionStage({
    components: profile.components,
    patterns,
    ...(profile.domainPack.composition.layout ? { layoutPolicy: profile.domainPack.composition.layout } : {}),
    ...(profile.domainPack.composition.composeProps ? { composeProps: profile.domainPack.composition.composeProps } : {}),
    visualCatalog: profile.visualCatalog,
  });
  try {
    const result = await stage.execute(undefined as never, {
      directionPlan: input.direction,
      contentModel: input.contentModel,
      components: profile.components,
      patterns,
      ...(input.figurePlans ? { figurePlans: input.figurePlans } : {}),
      ...(input.scenarios ? { scenarios: input.scenarios } : {}),
      ...(input.flowPlan ? { flowPlan: input.flowPlan } : {}),
    });
    if (result.status !== "succeeded") {
      return { ok: false, findings: [], error: result.failure.code };
    }
    const findings = validateComposition({
      direction: input.direction,
      contentModel: input.contentModel,
      scene: result.output,
      ...(input.figurePlans ? { figure: input.figurePlans } : {}),
      ...(input.scenarios ? { scenario: input.scenarios } : {}),
      ...(input.flowPlan ? { flow: input.flowPlan } : {}),
    });
    return { ok: true, representation: result.output, findings };
  } catch (error) {
    return { ok: false, findings: [], error: error instanceof Error ? error.message : String(error) };
  }
}

export function replayCompositionForRun(
  run: FrozenRun,
  direction: DirectionPlan | undefined = run.direction,
  contentModel: ContentModel | undefined = run.contentModel
): Promise<CompositionReplayResult> {
  if (!direction || !contentModel) {
    return Promise.resolve({ ok: false, findings: [], error: "缺少 DirectionPlan 或 ContentModel" });
  }
  return replayComposition({
    direction,
    contentModel,
    ...(run.meta?.domain ? { domain: run.meta.domain } : {}),
    ...(run.figurePlans ? { figurePlans: run.figurePlans } : {}),
    ...(run.scenarios ? { scenarios: run.scenarios } : {}),
    ...(run.flowPlan ? { flowPlan: run.flowPlan } : {}),
  });
}

export function recordedComposition(run: FrozenRun): SceneRepresentation | undefined {
  return readPayload<SceneRepresentation>(run.runDir, run.manifest.outputs?.composition);
}
