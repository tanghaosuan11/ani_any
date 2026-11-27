import { describe, expect, it } from "vitest";
import { defineContentModelStage } from "@aniany/authoring";

describe("content-model 保留关系端点（供视觉层建关系图）", () => {
  it("relations 带 kind 与两端引用", async () => {
    const stage = defineContentModelStage();
    const knowledge = {
      id: "kp",
      concepts: [],
      claims: [{ id: "c1", text: "甲", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" }],
      relations: [{ id: "r1", kind: "causes", fromRef: "e1", toRef: "e2" }],
      uncertainties: [],
      frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
      modelProvenance: { provider: "x", model: "x", promptVersion: "1" },
    };
    const source = { id: "s1", request: { question: "为什么", language: "zh" }, assets: [], readings: [], diagnostics: [] };
    const out = await stage.execute(undefined as never, { knowledge, source } as never);
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.relations).toEqual([{ id: "r1", kind: "causes", fromRef: "e1", toRef: "e2" }]);
  });
});
