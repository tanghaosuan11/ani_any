import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ArtifactEnvelope,
  ArtifactRef,
  ContentModel,
  DirectionPlan,
  FigurePlanBundle,
  FlowPlanBundle,
  KnowledgePack,
  ScenarioBundle,
} from "@aniany/contracts";

/** 只读打开冻结 baseline 里的单个 run；不写盘、不重跑阶段。 */

export interface FrozenRunManifest {
  outputs?: Record<string, ArtifactRef>;
}

export interface FrozenRunMeta {
  question?: string;
  domain?: string;
  knowledgeConcepts?: number;
  model?: string;
}

export interface FrozenRun {
  runId: string;
  runDir: string;
  manifest: FrozenRunManifest;
  meta?: FrozenRunMeta;
  contentModel?: ContentModel;
  knowledge?: KnowledgePack;
  direction?: DirectionPlan;
  figurePlans?: FigurePlanBundle;
  scenarios?: ScenarioBundle;
  flowPlan?: FlowPlanBundle;
}

export function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as T;
  } catch {
    return undefined;
  }
}

export function readPayload<T>(runDir: string, ref: ArtifactRef | undefined): T | undefined {
  if (!ref) return undefined;
  return readJson<ArtifactEnvelope<T>>(join(runDir, "artifacts", `${ref.contentHash}.json`))?.payload;
}

export function readFrozenRun(baselineDir: string, runId: string): FrozenRun {
  const runDir = join(baselineDir, runId);
  const manifest = readJson<FrozenRunManifest>(join(runDir, "runs", `${runId}.json`));
  if (!manifest) throw new Error(`baseline run 缺少清单：${runId}`);
  const outputs = manifest.outputs ?? {};
  return {
    runId,
    runDir,
    manifest,
    meta: readJson<FrozenRunMeta>(join(runDir, "meta.json")),
    contentModel: readPayload<ContentModel>(runDir, outputs["content-model"]),
    knowledge: readPayload<KnowledgePack>(runDir, outputs.knowledge),
    direction: readPayload<DirectionPlan>(runDir, outputs.direction),
    figurePlans: readPayload<FigurePlanBundle>(runDir, outputs["figure-plan"]),
    scenarios: readPayload<ScenarioBundle>(runDir, outputs.scenario),
    flowPlan: readPayload<FlowPlanBundle>(runDir, outputs["flow-plan"]),
  };
}
