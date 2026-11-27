import type { ArtifactEnvelope, ArtifactRef } from "@aniany/contracts";
import type { ArtifactGraph, EditOutcome, RunSummary, StageImpact, WritableSource } from "@aniany/debug-contracts";
import { buildGraph } from "@aniany/debug-core";
import { DebugSource } from "../../lib/debug/source";
import { revertStagePayload, stageImpact, updateStagePayload } from "../../lib/debug/edit-payload";
import { freezeRun } from "../../lib/debug/freeze";
import { recallStage } from "../../lib/debug/recall-stage";
import { rerunRun } from "../../lib/rerun-run";
import { runOffline } from "../../lib/run-offline";

/** ai-runs 目录的产物来源：现算/磁盘切换由 DebugSource 负责，这里只做接口适配。 */
export class FileRunSource implements WritableSource {
  readonly id = "run";
  readonly kind = "run" as const;

  constructor(readonly debug: DebugSource) {}

  listRuns(): Promise<RunSummary[]> {
    return this.debug.list();
  }

  async graph(runId: string): Promise<ArtifactGraph> {
    const detail = await this.debug.open(runId);
    return buildGraph({ runId, status: detail.manifest.status, stageRuns: detail.manifest.stageRuns });
  }

  read(runId: string, ref: ArtifactRef): Promise<ArtifactEnvelope<unknown>> {
    return this.debug.read(runId, ref);
  }

  playable(runId: string): Promise<string | undefined> {
    return this.debug.playable(runId);
  }

  updatePayload(runId: string, stageId: string, payload: unknown, opts: { force?: boolean } = {}): Promise<EditOutcome> {
    return updateStagePayload(runId, stageId, payload, opts);
  }

  revert(runId: string, stageId: string): Promise<EditOutcome> {
    return revertStagePayload(runId, stageId);
  }

  impact(runId: string, stageId: string): Promise<StageImpact> {
    return Promise.resolve(stageImpact(runId, stageId));
  }

  async recompute(runId: string, opts: { from?: string } = {}): Promise<{ runId: string }> {
    const result = await rerunRun(runId, { ...(opts.from ? { from: opts.from } : {}) });
    return { runId: result.runId };
  }

  async recall(runId: string, stageId: string): Promise<{ runId: string }> {
    const result = await recallStage(runId, stageId);
    return { runId: result.runId };
  }

  async freeze(runId: string): Promise<{ target: string; copied: string[] }> {
    return freezeRun(runId);
  }

  async offline(question: string): Promise<{ runId: string }> {
    const result = await runOffline(question || "解方程 2x + 3 = 7");
    return { runId: result.runId };
  }
}
