import type { ArtifactEnvelope, ArtifactRef } from "@aniany/contracts";
import type { ArtifactGraph, RunSummary } from "./graph";

export interface StageImpact {
  stageId: string;
  editable: boolean;
  /** 下游确定性阶段：保存后会按当前代码重算。 */
  recompute: string[];
  /** 下游模型阶段：沿用旧产物，不会重调模型，改动传播在这里断掉。 */
  reuse: string[];
  editCount: number;
}

export type EditOutcome =
  | { ok: true; stageId: string; contentHash: string; playableUpdated: boolean }
  | { ok: false; error: string; failedStageId?: string };

export interface EditHistoryEntry {
  at: string;
  /** 编辑前后的 contentHash：既能显示，也能直接拿来读产物做 diff。 */
  before: string;
  after: string;
}

/** 一次编辑在整条运行里的影响（跨阶段审计用）。 */
export interface RunEditEntry extends EditHistoryEntry {
  stageId: string;
  /** 编辑前后 hash 变了的阶段（含被编辑阶段）；旧记录没有快照时为空。 */
  changedStages: string[];
}

export interface ArtifactSource {
  id: string;
  kind: "run" | "fixture" | "live";
  listRuns(): Promise<RunSummary[]>;
  graph(runId: string): Promise<ArtifactGraph>;
  read(runId: string, ref: ArtifactRef): Promise<ArtifactEnvelope<unknown>>;
  playable(runId: string): Promise<string | undefined>;
}

export interface WritableSource extends ArtifactSource {
  updatePayload(runId: string, stageId: string, payload: unknown, opts?: { force?: boolean }): Promise<EditOutcome>;
  revert(runId: string, stageId: string): Promise<EditOutcome>;
  impact(runId: string, stageId: string): Promise<StageImpact>;
  recompute(runId: string, opts?: { from?: string }): Promise<{ runId: string }>;
  recall(runId: string, stageId: string, opts?: { model?: string }): Promise<{ runId: string }>;
  freeze(runId: string): Promise<{ target: string; copied: string[] }>;
  offline(question: string): Promise<{ runId: string }>;
}
