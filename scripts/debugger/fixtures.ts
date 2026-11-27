import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PipelineRunManifest } from "@aniany/pipeline";
import type { FixtureVerifyResult, FixtureVerifyStage, FixtureVerifySummary } from "@aniany/debug-contracts";
import { summarizeFixtureResults } from "@aniany/debug-core";
import { recomputeRun } from "../lib/live-run";
import { isSafeRunId } from "../lib/run-history";
import { FIXTURES_DIR } from "./sources/fixture";

function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as T;
  } catch {
    return undefined;
  }
}

function fixtureIds(baseDir: string): string[] {
  return readdirSync(baseDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isSafeRunId(entry.name))
    .map((entry) => entry.name)
    .sort();
}

/**
 * 单个 fixture 的回归验证：按当前代码现算，与冻结时 manifest 的产物 hash 对比。
 * 模型阶段 hash 应不变（复用产物），确定性阶段变化说明行为变了。
 */
export async function verifyFixture(runId: string, baseDir: string = FIXTURES_DIR): Promise<FixtureVerifyResult> {
  if (!isSafeRunId(runId)) throw new Error(`runId 不合法：${runId}`);
  const dir = join(baseDir, runId);
  const disk = readJson<PipelineRunManifest>(join(dir, "runs", `${runId}.json`));
  const meta = readJson<{ question?: string }>(join(dir, "meta.json"));
  const question = meta?.question ?? "";
  try {
    const live = await recomputeRun(runId, baseDir);
    const failed = live.manifest.stageRuns.find((run) => run.status === "failed");
    const stageIds = new Set([...(disk ? Object.keys(disk.outputs) : []), ...Object.keys(live.manifest.outputs)]);
    const changed: FixtureVerifyStage[] = [];
    for (const stageId of [...stageIds].sort()) {
      const before = disk?.outputs[stageId]?.contentHash;
      const after = live.manifest.outputs[stageId]?.contentHash;
      if (before === after) continue;
      changed.push({
        stageId,
        kind: !before ? "added" : !after ? "removed" : "changed",
        ...(before ? { before: before.slice(0, 10) } : {}),
        ...(after ? { after: after.slice(0, 10) } : {}),
      });
    }
    return {
      runId,
      question,
      ok: !failed,
      ...(failed ? { failedStageId: failed.stageId, ...(failed.failure?.message ? { error: failed.failure.message } : {}) } : {}),
      changed,
    };
  } catch (error) {
    return { runId, question, ok: false, error: error instanceof Error ? error.message : String(error), changed: [] };
  }
}

export async function verifyFixtures(baseDir: string = FIXTURES_DIR): Promise<FixtureVerifySummary> {
  const results: FixtureVerifyResult[] = [];
  for (const runId of fixtureIds(baseDir)) results.push(await verifyFixture(runId, baseDir));
  return summarizeFixtureResults(results);
}
