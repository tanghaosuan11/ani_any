import { describe, expect, it } from "vitest";
import type { LessonBeat, ScenarioMaterial } from "@aniany/contracts";
import { planScenarioChoreography } from "../src/staging-scenario";

const material: ScenarioMaterial = {
  schemaVersion: "scenario-bundle/2",
  id: "sm-1",
  panels: [],
  canvases: [
    {
      id: "cv-1",
      visual: {
        groups: [
          { id: "c1", title: "债权人", entityRefs: ["jia"] },
          { id: "c2", title: "债务人", entityRefs: ["yi"] },
        ],
        entities: [
          { id: "jia", kind: "person", label: "甲", status: "positive" },
          { id: "yi", kind: "person", label: "乙", status: "warning" },
        ],
        relations: [{ id: "r1", from: "jia", to: "yi", label: "通知", status: "negative", blocked: true }],
      },
      steps: [
        { stepRef: "s1", addedRefs: ["jia"] },
        { stepRef: "s2", addedRefs: ["yi", "r1"] },
      ],
    },
  ],
};

const beats: LessonBeat[] = [
  {
    id: "b1",
    stepRef: "s1",
    narration: { text: "甲", sentences: ["甲"], claimRefs: [], semanticRefs: [] },
    teaching: { emphasisRefs: [] },
    interactionIntents: [],
  },
  {
    id: "b2",
    stepRef: "s2",
    narration: { text: "乙", sentences: ["乙"], claimRefs: [], semanticRefs: [] },
    teaching: { emphasisRefs: [] },
    interactionIntents: [],
  },
  {
    id: "b3",
    stepRef: "s2",
    narration: { text: "关系", sentences: ["关系"], claimRefs: [], semanticRefs: [] },
    teaching: { emphasisRefs: [] },
    interactionIntents: [],
  },
];

describe("Scenario 浮层编排", () => {
  it("画布转成 overlay，按 Beat 出现新增元素", () => {
    const plan = planScenarioChoreography(material, beats, "scenario-scene-1");
    expect(plan).toBeDefined();
    if (!plan) return;
    expect(plan.nodeBeatId).toBe("b1");
    const first = plan.partChanges.get("b1") ?? [];
    expect(first.some((change) => change.part === "scenario-scene-1#e-jia" && change.action === "show")).toBe(true);
    expect(first.some((change) => change.part === "scenario-scene-1#c-c1" && change.action === "show")).toBe(true);
    const second = plan.partChanges.get("b2") ?? [];
    expect(second.some((change) => change.part === "scenario-scene-1#e-yi" && change.action === "show")).toBe(true);
    expect(second.some((change) => change.part === "scenario-scene-1#r-r1" && change.action === "show")).toBe(true);
  });

  it("status 转成组件 tone", () => {
    const plan = planScenarioChoreography(material, beats, "scenario-scene-1");
    const columns = plan?.props.columns as Array<{ id: string }>;
    const entities = plan?.props.entities as Array<{ id: string; tone?: string }>;
    expect(columns.map((column) => column.id)).toEqual(["c1", "c2"]);
    expect(entities.find((entity) => entity.id === "jia")?.tone).toBe("success");
    expect(entities.find((entity) => entity.id === "yi")?.tone).toBe("warn");
  });

  it("没有可用 Beat 时不产浮层", () => {
    const plan = planScenarioChoreography({ ...material, canvases: undefined, panels: [] }, beats, "scenario-scene-1");
    expect(plan).toBeUndefined();
  });
});
