import { describe, expect, it } from "vitest";
import type { CapabilitySnapshot } from "@aniany/contracts";
import { goldenCases } from "../../../tests/fixtures/golden";
import { defineDirectionStage } from "../src/index";

const capSnapshot: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap",
  targetProfile: "web",
  visual: [],
  interaction: [
    { id: "interaction.choice", kind: "interaction", version: "1", summary: "选择", supports: [], refs: [], constraints: {}, platforms: ["web"] },
  ],
  contentHash: "c",
};

describe("确定性导演（golden 驱动）", () => {
  it("解方程：一个场景连续演进，verify 步骤有交互", async () => {
    const c = goldenCases[0]!;
    const stage = defineDirectionStage({ capabilitySnapshot: capSnapshot });
    const outcome = await stage.execute(undefined as never, {
      contentModel: c.contentModel,
      capability: capSnapshot,
      frame: c.contentModel.frame,
    });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;
    const plan = outcome.output;

    expect(plan.scenes).toHaveLength(1);
    const beats = plan.scenes.flatMap((s) => s.beats);
    for (const step of c.contentModel.steps ?? []) {
      expect(beats.some((b) => b.contentStepRef === step.id)).toBe(true);
    }
    expect(beats.some((b) => b.interactionIntents.length > 0)).toBe(true);

    for (const scene of plan.scenes) {
      for (const beat of scene.beats) {
        expect(beat.semanticRefs.length).toBeGreaterThan(0);
      }
    }
  });

  it("自由落体：步骤语义引用指向正确实体（g/t/s）", async () => {
    const c = goldenCases[1]!;
    const stage = defineDirectionStage({ capabilitySnapshot: capSnapshot });
    const outcome = await stage.execute(undefined as never, {
      contentModel: c.contentModel,
      capability: capSnapshot,
      frame: c.contentModel.frame,
    });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;
    const plan = outcome.output;

    const step2 = plan.scenes.flatMap((s) => s.beats).find((b) => b.contentStepRef === "s2")!;
    expect(step2.semanticRefs).toContain("e-g");
    expect(step2.semanticRefs).toContain("e-t");
  });
});
