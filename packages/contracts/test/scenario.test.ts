import { describe, expect, it } from "vitest";
import { ScenarioBundleSchema, scenarioColumnPartOf, scenarioPartNames, scenarioPartOf, type ScenarioVisual } from "../src/index";

const visual: ScenarioVisual = {
  columns: [{ id: "c1", title: "一审", entities: ["court"] }, { id: "c2", entities: ["gao"] }],
  entities: [
    { id: "court", kind: "institution", label: "法院" },
    { id: "gao", kind: "person", label: "高某" },
  ],
  tags: [{ id: "term", entity: "gao", text: "4 年" }],
  relations: [{ id: "judge", from: "court", to: "gao", blocked: true }],
  marks: [{ id: "x", entity: "gao", kind: "cross" }],
};

describe("情景面板合同", () => {
  it("面板按步骤校验，reveal 至少一批", () => {
    const bundle = { schemaVersion: "scenario-bundle/1", id: "sb", panels: [{ stepRef: "step-opt-A", visual, reveal: [["court", "gao"], ["judge"]] }] };
    expect(ScenarioBundleSchema.parse(bundle).panels).toHaveLength(1);
    expect(() => ScenarioBundleSchema.parse({ ...bundle, panels: [{ ...bundle.panels[0], reveal: [] }] })).toThrow();
    expect(() => ScenarioBundleSchema.parse({ ...bundle, panels: [{ ...bundle.panels[0], visual: { ...visual, entities: [{ id: "a", kind: "robot", label: "?" }] } }] })).toThrow();
  });

  it("有标题的列才有列标题部件", () => {
    expect(["court", "term", "judge", "x", "nope"].map((id) => scenarioPartOf(visual, id))).toEqual(["e-court", "t-term", "r-judge", "m-x", undefined]);
    expect(scenarioColumnPartOf(visual, "court")).toBe("c-c1");
    expect(scenarioColumnPartOf(visual, "gao")).toBeUndefined();
    expect(scenarioPartNames(visual)).toEqual(["c-c1", "e-court", "e-gao", "t-term", "r-judge", "m-x"]);
  });
});
