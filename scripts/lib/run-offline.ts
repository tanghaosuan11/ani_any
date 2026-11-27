/**
 * 离线运行共享逻辑：用脚本化模型跑一次全链路并落盘到 ai-runs/<runId>/。
 * run.ts（offline 分支）与 studio 的 rerun 共用，保证落盘格式一致。
 */
import type { PracticePolicy, RunRequest } from "@aniany/contracts";
import { ScriptedChatModel, ScriptedVisionModel } from "@aniany/models";
import { runPipeline } from "@aniany/pipeline";
import { buildWorkflow, profileFor } from "./profiles";
import { finishRun, openRun } from "./run-artifacts";
import { runExclusive } from "./run-executor";
import { newRunId } from "./run-id";

export const SCRIPTED_EXTRACTION = {
  concepts: [{ id: "c-x", term: "方程" }],
  claims: [
    { id: "claim-1", text: "x = 2", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
  ],
  relations: [],
  uncertainties: [],
  frame: {
    intent: "solve",
    domainPackId: "algebra",
    contentKind: "computed",
    audience: { language: "zh" },
    depth: "standard",
    requiredCapabilities: ["visual.equation.transform"],
  },
};

export interface OfflineRunResult {
  runId: string;
  outDir: string;
  status: string;
  question: string;
  compiledOk?: boolean;
}

export interface OfflineRunOptions {
  practice?: PracticePolicy;
  objects?: boolean;
  stagingMode?: "legacy" | "scene-staging";
}

export function runOffline(question: string, options: OfflineRunOptions = {}): Promise<OfflineRunResult> {
  return runExclusive(() => runOfflineOnce(question, options));
}

async function runOfflineOnce(question: string, options: OfflineRunOptions): Promise<OfflineRunResult> {
  const chat = new ScriptedChatModel("offline", () => SCRIPTED_EXTRACTION);
  const vision = new ScriptedVisionModel("offline-vision", () => ({ description: "方程题" }));
  const stagingMode = options.stagingMode ?? "scene-staging";
  const workflow = buildWorkflow(profileFor("algebra"), { chat }, {
    vision,
    ...(options.practice ? { practice: options.practice } : {}),
    ...(options.objects !== undefined ? { objects: options.objects } : {}),
    stagingMode,
  });

  const seed: RunRequest = { question, language: "zh" };
  const runId = newRunId();
  const opened = openRun(runId);
  const result = await runPipeline(opened.runtime, workflow, { seed, runId });
  const { compiled } = await finishRun({
    runId,
    opened,
    result,
    writePlayable: true,
    identity: {
      source: "offline",
      question,
      createdAt: new Date().toISOString(),
      domain: "algebra",
      ...(options.practice ? { practice: options.practice } : {}),
      ...(options.objects !== undefined ? { objects: options.objects } : {}),
      stagingMode,
    },
  });

  return { runId, outDir: opened.outDir, status: result.manifest.status, question, ...(compiled ? { compiledOk: compiled.ok } : {}) };
}
