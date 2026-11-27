import type { DiffResult } from "../../../apps/debugger/src/types";

/** 最小清单形状：Studio、CLI、fixture 都满足。 */
export interface ManifestLike {
  outputs: Record<string, { contentHash: string }>;
  stageRuns: Array<{ stageId: string; status: string }>;
}

/** 两个 run 的阶段 hash/status 对比；Studio 的 diff API 与 inspect --diff 共用。 */
export function diffManifests(
  aId: string,
  a: ManifestLike,
  bId: string,
  b: ManifestLike
): DiffResult {
  const leftStatus = new Map(a.stageRuns.map((run) => [run.stageId, run.status]));
  const rightStatus = new Map(b.stageRuns.map((run) => [run.stageId, run.status]));
  const ids = new Set([...Object.keys(a.outputs), ...Object.keys(b.outputs), ...leftStatus.keys(), ...rightStatus.keys()]);
  return {
    a: aId,
    b: bId,
    stages: [...ids].sort().map((stageId) => ({
      stageId,
      ...(a.outputs[stageId]?.contentHash ? { before: a.outputs[stageId]!.contentHash } : {}),
      ...(b.outputs[stageId]?.contentHash ? { after: b.outputs[stageId]!.contentHash } : {}),
      ...(leftStatus.has(stageId) ? { beforeStatus: leftStatus.get(stageId) } : {}),
      ...(rightStatus.has(stageId) ? { afterStatus: rightStatus.get(stageId) } : {}),
    })),
  };
}
