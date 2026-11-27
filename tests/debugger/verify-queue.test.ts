import { describe, expect, it } from "vitest";
import type { FixtureVerifyResult } from "@aniany/debug-contracts";
import { runVerifyQueue } from "../../apps/debugger/src/lib/verify-queue";

function result(runId: string): FixtureVerifyResult {
  return { runId, question: runId, ok: true, changed: [] };
}

describe("逐条验证队列", () => {
  it("取消后不再验证剩余条目", async () => {
    const seen: string[] = [];
    let calls = 0;
    const results = await runVerifyQueue({
      ids: ["a", "b", "c", "d"],
      verify: async (id) => {
        seen.push(id);
        return result(id);
      },
      cancelled: () => calls++ >= 2,
    });
    expect(seen).toEqual(["a", "b"]);
    expect(results.map((item) => item.runId)).toEqual(["a", "b"]);
  });

  it("每跑完一条回调累计结果", async () => {
    const sizes: number[] = [];
    const progress: string[] = [];
    await runVerifyQueue({
      ids: ["a", "b"],
      verify: async (id) => result(id),
      onResult: (partial) => sizes.push(partial.length),
      onProgress: (done, total, current) => progress.push(`${done}/${total}${current ? `:${current}` : ""}`),
    });
    expect(sizes).toEqual([1, 2]);
    expect(progress).toEqual(["0/2:a", "1/2", "1/2:b", "2/2"]);
  });

  it("入口条目为空时直接返回", async () => {
    let called = 0;
    const results = await runVerifyQueue({ ids: [], verify: async () => (called++, result("x")) });
    expect(results).toEqual([]);
    expect(called).toBe(0);
  });
});
