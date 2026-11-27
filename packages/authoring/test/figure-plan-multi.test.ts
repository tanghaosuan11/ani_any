import { describe, expect, it } from "vitest";
import type { ContentModel, SourceBundle } from "@aniany/contracts";
import { ScriptedChatModel, type ChatRequest } from "@aniany/models";
import { defineFigurePlanStage } from "../src/index";

const source: SourceBundle = {
  id: "src",
  request: { question: "电路和受力结合题", language: "zh" },
  assets: [],
  readings: [],
  diagnostics: [],
};

const contentModel: ContentModel = {
  schemaVersion: "content-model/1",
  id: "cm",
  kind: "narrative",
  frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
  sourceRefs: ["src"],
  entities: [],
  claims: [],
  relations: [],
  assumptions: [],
  uncertainties: [],
};

const circuitPlan = {
  schemaVersion: "figure-plan/1",
  domain: "circuit",
  archetype: "schematic",
  entities: [{ id: "b", role: "battery", symbol: "battery" }],
  relations: [],
};

const mechanicsPlan = {
  schemaVersion: "figure-plan/1",
  domain: "mechanics",
  archetype: "schematic",
  entities: [
    { id: "body", role: "object", symbol: "block" },
    { id: "gravity", role: "gravity", symbol: "forceArrow", data: { magnitude: 1 } },
  ],
  relations: [],
};

function byDomain(request: ChatRequest) {
  return request.user.includes("Domain: circuit") ? circuitPlan : mechanicsPlan;
}

describe("figure-plan：多学科族同课", () => {
  it("多个任务各产出一张带 capability 的计划", async () => {
    const stage = defineFigurePlanStage({
      model: new ScriptedChatModel("t", byDomain),
      tasks: [
        { domain: "circuit", capability: "visual.diagram.circuit" },
        { domain: "mechanics", capability: "visual.diagram.mechanics" },
      ],
    });
    const out = await stage.execute(undefined as never, { source, contentModel });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.domain).toBe("multi");
    expect(out.output.plans.map((entry) => [entry.domain, entry.capability, entry.plan.domain])).toEqual([
      ["circuit", "visual.diagram.circuit", "circuit"],
      ["mechanics", "visual.diagram.mechanics", "mechanics"],
    ]);
  });

  it("一个任务失败不影响其它任务", async () => {
    const stage = defineFigurePlanStage({
      model: new ScriptedChatModel("t", (request) =>
        request.user.includes("Domain: circuit")
          ? { ...circuitPlan, relations: [{ id: "w", from: { entity: "ghost" }, to: { entity: "b" }, kind: "wire" }] }
          : mechanicsPlan
      ),
      tasks: [
        { domain: "circuit", capability: "visual.diagram.circuit" },
        { domain: "mechanics", capability: "visual.diagram.mechanics" },
      ],
    });
    const out = await stage.execute(undefined as never, { source, contentModel });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.plans.map((entry) => entry.domain)).toEqual(["mechanics"]);
    expect(out.output.diagnostics?.some((diagnostic) => diagnostic.severity === "warning")).toBe(true);
  });
});
