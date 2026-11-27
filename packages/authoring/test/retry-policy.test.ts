import { describe, expect, it } from "vitest";
import { defineDerivationStage } from "../src/derivation";
import { defineFigurePlanStage } from "../src/figure-plan";
import { defineFlowPlanStage } from "../src/flow-plan";
import { defineScenarioStage } from "../src/scenario";

describe("可选阶段的重试责任", () => {
  it("可选阶段不重试", () => {
    const stages = [defineScenarioStage(), defineFlowPlanStage(), defineDerivationStage(), defineFigurePlanStage()];
    for (const stage of stages) {
      expect(stage.failure, stage.id).toEqual({ retryableCodes: [], maxAttempts: 1 });
    }
  });
});
