import { describe, expect, it } from "vitest";
import { goldenCases } from "./fixtures/golden";
import { compileContentCase } from "../scripts/lib/demo-compile";
import { deterministicProfile } from "../scripts/lib/profiles";

describe("播放器内置案例按生产装配编译", () => {
  it("golden 案例能路由并编译", async () => {
    for (const caseData of goldenCases) {
      const artifact = await compileContentCase(caseData.contentModel, caseData.question, deterministicProfile(caseData.question));
      expect(artifact.ok, caseData.id).toBe(true);
      expect(artifact.issues.filter((i) => i.severity === "error"), caseData.id).toEqual([]);
    }
  });

  it("求解器认领领域，其余落 general", () => {
    // 解得出的方程由通用策略认领。
    expect(deterministicProfile("解方程 2x + 3 = 7").id).toBe("general");
  });

  it("求解器的拆拍规则随能力并入通用", async () => {
    const linear = goldenCases.find((c) => c.id === "linear-equation")!;
    const artifact = await compileContentCase(linear.contentModel, linear.question, deterministicProfile(linear.question));
    const playable = JSON.parse(artifact.playable) as { timeline: Array<{ kind: string }> };
    expect(playable.timeline.filter((e) => e.kind === "narration")).toHaveLength(7);
    expect(deterministicProfile("光合作用的过程是怎样的？").id).toBe("general");
  });
});
