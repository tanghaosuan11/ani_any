import { describe, expect, it } from "vitest";
import type { ComponentSnapshot } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { defineCompositionStage, defineDirectionStage, defineFigurePlanStage, defineFlowPlanStage, defineScenarioStage, selectComponentType } from "../src/index";

function makeComponents(): ComponentSnapshot {
  return {
    schemaVersion: "component-snapshot/1",
    id: "cs",
    targetProfile: "web",
    components: [
      textRecipe("text", { implements: ["visual.text"] }),
      textRecipe("equation", { implements: ["visual.equation.transform"] }),
    ],
    contentHash: "cs",
  };
}

describe("composition 能力→组件选择", () => {
  it("按 requiredCapabilities 选", () => {
    const choice = selectComponentType(["visual.equation.transform"], makeComponents());
    expect(choice).toEqual({ type: "equation", via: "visual.equation.transform" });
  });

  it("缺能力时回退 visual.text", () => {
    const choice = selectComponentType(["visual.unknown"], makeComponents());
    expect("type" in choice && choice.type).toBe("text");
  });

  it("无任何实现时返回 gap", () => {
    const empty: ComponentSnapshot = { schemaVersion: "component-snapshot/1", id: "empty", targetProfile: "web", components: [], contentHash: "e" };
    const choice = selectComponentType(["visual.unknown"], empty);
    expect("gap" in choice).toBe(true);
  });

  it("theme/language 从能力注入，不写死", () => {
    const stage = defineCompositionStage({
      components: makeComponents(),
      theme: { id: "chalkboard" },
      language: "en",
    });
    expect(stage.capabilities.theme?.id).toBe("chalkboard");
    expect(stage.capabilities.language).toBe("en");
  });
});

describe("direction 独立性", () => {
  it("direction 不依赖 knowledge", () => {
    const stage = defineDirectionStage({
      capabilitySnapshot: {
        schemaVersion: "capability-snapshot/1",
        id: "cap",
        targetProfile: "web",
        visual: [],
        interaction: [],
        contentHash: "c",
      },
    });
    const depIds = stage.dependencies.map((d) => d.stageId);
    expect(depIds).toContain("content-model");
    expect(depIds).not.toContain("knowledge");
  });

  it("画面计划阶段不依赖 direction", () => {
    for (const stage of [defineFigurePlanStage(), defineScenarioStage(), defineFlowPlanStage()]) {
      const depIds = stage.dependencies.map((d) => d.stageId);
      expect(depIds).not.toContain("direction");
      for (const depId of depIds) expect(["source", "content-model", "lesson-script"]).toContain(depId);
    }
  });
});
