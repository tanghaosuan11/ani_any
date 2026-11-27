import type { ArtifactGraph, DiffStage } from "@aniany/debug-contracts";

/** 两个 run 的产物图按 stageId 对齐：只看 hash 与状态，不读 payload。 */
export function diffGraphs(a: ArtifactGraph, b: ArtifactGraph): DiffStage[] {
  const stageIds = new Set<string>([...a.byStage.keys(), ...b.byStage.keys()]);
  const stages: DiffStage[] = [];
  for (const stageId of stageIds) {
    const left = a.byStage.get(stageId);
    const right = b.byStage.get(stageId);
    const leftRun = a.stageRuns.find((run) => run.stageId === stageId);
    const rightRun = b.stageRuns.find((run) => run.stageId === stageId);
    stages.push({
      stageId,
      ...(left ? { before: left.ref.contentHash } : {}),
      ...(right ? { after: right.ref.contentHash } : {}),
      ...(leftRun ? { beforeStatus: leftRun.status } : {}),
      ...(rightRun ? { afterStatus: rightRun.status } : {}),
    });
  }
  stages.sort((x, y) => x.stageId.localeCompare(y.stageId));
  return stages;
}

export interface StageCacheExplanation {
  same: boolean;
  /** 第一个不同的输入（contentHash 不一致）。 */
  differingInput?: { producerStageId: string; contentHash: string };
}

/** 缓存命中解释：比较两个 stageRun 的输入集合。 */
export function explainCache(
  current: { inputRefs: ReadonlyArray<{ contentHash: string; producerStageId: string }> },
  previous: { inputRefs: ReadonlyArray<{ contentHash: string; producerStageId: string }> }
): StageCacheExplanation {
  const before = new Map(previous.inputRefs.map((ref) => [`${ref.producerStageId}:${ref.contentHash}`, ref]));
  for (const ref of current.inputRefs) {
    if (!before.has(`${ref.producerStageId}:${ref.contentHash}`)) {
      return { same: false, differingInput: { producerStageId: ref.producerStageId, contentHash: ref.contentHash } };
    }
  }
  if (current.inputRefs.length !== previous.inputRefs.length) return { same: false };
  return { same: true };
}
