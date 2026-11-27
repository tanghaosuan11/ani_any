import type { FixtureVerifyResult } from "@aniany/debug-contracts";

/**
 * 逐条验证：每跑完一条就回调进度与累计结果，取消只在条目之间生效。
 * 抽出来是为了让 UI 的进度/取消/子集行为有单测，而不是埋在组件里。
 */
export async function runVerifyQueue(options: {
  ids: readonly string[];
  verify(id: string): Promise<FixtureVerifyResult>;
  onProgress?(done: number, total: number, current?: string): void;
  onResult?(results: readonly FixtureVerifyResult[]): void;
  cancelled?(): boolean;
}): Promise<FixtureVerifyResult[]> {
  const results: FixtureVerifyResult[] = [];
  const total = options.ids.length;
  for (const id of options.ids) {
    if (options.cancelled?.()) break;
    options.onProgress?.(results.length, total, id);
    results.push(await options.verify(id));
    options.onResult?.([...results]);
    options.onProgress?.(results.length, total);
  }
  return results;
}
