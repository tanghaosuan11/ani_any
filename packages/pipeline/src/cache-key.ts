import { contentHash } from "./hash";

/** 缓存键 = stageId + 两个版本 + 依赖 contentHash + 非敏感 settings + extras。 */
export interface CacheKeyInput {
  stageId: string;
  contractVersion: string;
  implementationVersion: string;
  dependencyHashes: Array<{ stageId: string; contentHash: string }>;
  settings: Record<string, unknown>;
  extras?: Record<string, unknown>;
}

export function computeCacheKey(input: CacheKeyInput): string {
  const dependencyHashes = [...input.dependencyHashes].sort((a, b) =>
    a.stageId.localeCompare(b.stageId)
  );
  return contentHash({
    stageId: input.stageId,
    contractVersion: input.contractVersion,
    implementationVersion: input.implementationVersion,
    dependencies: dependencyHashes,
    settings: input.settings,
    extras: input.extras ?? {},
  });
}
