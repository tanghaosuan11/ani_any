import { describe, expect, it } from "vitest";
import type { CapabilitySnapshot, ComponentSnapshot } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { defineCompositionStage, defineDirectionStage } from "@aniany/authoring";
import { compileDocument } from "@aniany/engine";
import { linearEquation } from "../../../tests/fixtures/golden";

const capSnapshot: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap",
  targetProfile: "web",
  visual: [
    { id: "visual.equation.transform", kind: "visual", version: "1", summary: "方程变换", supports: [], refs: [], constraints: {}, platforms: ["web"] },
    { id: "visual.text", kind: "visual", version: "1", summary: "文本", supports: [], refs: [], constraints: {}, platforms: ["web"] },
  ],
  interaction: [{ id: "interaction.choice", kind: "interaction", version: "1", summary: "选择", supports: [], refs: [], constraints: {}, platforms: ["web"] }],
  contentHash: "c",
};

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs",
  targetProfile: "web",
  components: [
    textRecipe("text", { implements: ["visual.text"] }),
    textRecipe("equation", { implements: ["visual.equation.transform"] }),
  ],
  contentHash: "cs",
};

describe("golden 驱动的确定性下游（direction → composition → compile）", () => {
  it("解方程产出分场景与逐句字幕", async () => {
    const direction = defineDirectionStage({ capabilitySnapshot: capSnapshot });
    const d = await direction.execute(undefined as never, {
      contentModel: linearEquation.contentModel,
      capability: capSnapshot,
      frame: linearEquation.contentModel.frame,
    });
    expect(d.status).toBe("succeeded");
    if (d.status !== "succeeded") return;
    expect(d.output.scenes).toHaveLength(1);

    const composition = defineCompositionStage({ components });
    const c = await composition.execute(undefined as never, {
      directionPlan: d.output,
      contentModel: linearEquation.contentModel,
      components,
      patterns: [],
    });
    expect(c.status).toBe("succeeded");
    if (c.status !== "succeeded") return;

    const artifact = compileDocument(c.output.document, {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components,
      limits: {},
    });
    expect(artifact.ok).toBe(true);

    const playable = JSON.parse(artifact.playable);
    const narrations = playable.timeline.filter((e: { kind: string }) => e.kind === "narration");
    expect(narrations.length).toBeGreaterThanOrEqual(5);
  });
});
