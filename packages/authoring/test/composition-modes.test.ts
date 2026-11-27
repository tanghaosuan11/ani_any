import { describe, expect, it } from "vitest";
import type { ComponentSnapshot, ContentModel, DirectionPlan, FlowPlanBundle } from "@aniany/contracts";
import { procedureSceneIds } from "../src/composition-procedure";
import { planTimelineScenes } from "../src/composition-timeline";
import { planComparisonScenes } from "../src/composition-compare";

const components = {
  schemaVersion: "component-snapshot/1",
  id: "cs-test",
  targetProfile: "web",
  contentHash: "h",
  components: [
    { type: "procedure-step", implements: ["visual.procedure-step"] },
    { type: "timeline", implements: ["visual.timeline"] },
    { type: "compare", implements: ["visual.compare"] },
  ].map((component) => ({
    ...component,
    version: "1",
    propsSchema: { parse: (value: unknown) => value },
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web"],
    semanticCategory: "test",
    expand: () => ({ kind: "group", children: [] }),
  })),
} as unknown as ComponentSnapshot;

const chart = {
  nodes: [
    { id: "n1", kind: "given", text: "准备", stepRef: "s1" },
    { id: "n2", kind: "step", text: "执行", stepRef: "s2" },
  ],
  edges: [{ id: "e1", from: "n1", to: "n2" }],
};
const flow = { schemaVersion: "flow-plan/1", id: "fp", chart } as unknown as FlowPlanBundle;

function direction(steps: string[]): DirectionPlan {
  return {
    scenes: [
      {
        id: "scene-1",
        beats: steps.map((step, index) => ({
          id: `b${index + 1}`,
          contentStepRef: step,
          visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] },
          interactionIntents: [],
        })),
      },
    ],
  } as unknown as DirectionPlan;
}

describe("场景模式优先级", () => {
  it("timeline 请求优先于对比栏", () => {
    const content = {
      kind: "comparative",
      layout: "timeline",
      steps: [
        { id: "s1", kind: "reason", description: "起点：A。" },
        { id: "s2", kind: "reason", description: "终点：B。" },
      ],
      entities: [],
      relations: [],
      plots: [],
      geometry: [],
    } as unknown as ContentModel;
    const dir = direction(["s1", "s2"]);
    expect(planTimelineScenes(dir, content, undefined, components).size).toBe(1);
    expect(planComparisonScenes(dir, content, undefined, components).size).toBe(0);
  });

  it("timeline 请求优先于流程图", () => {
    const content = {
      kind: "procedural",
      layout: "timeline",
      steps: [
        { id: "s1", kind: "reason", description: "起点在隋代。" },
        { id: "s2", kind: "reason", description: "终点在清末。" },
      ],
      entities: [],
      relations: [],
      plots: [],
      geometry: [],
    } as unknown as ContentModel;
    const dir = direction(["s1", "s2"]);
    expect(procedureSceneIds(dir, content, flow, components).size).toBe(0);
    expect(planTimelineScenes(dir, content, flow, components).size).toBe(1);
  });

  it("有流程图时对比栏不接管", () => {
    const content = {
      kind: "comparative",
      steps: [
        { id: "s1", kind: "reason", description: "比较维度：成本、能量密度。" },
        { id: "s2", kind: "reason", description: "锂电池的主要优势是能量密度高。" },
        { id: "s3", kind: "reason", description: "铅酸电池的主要优势是成本低。" },
      ],
      entities: [
        { id: "li", label: "锂电池" },
        { id: "lead", label: "铅酸电池" },
        { id: "cost", label: "成本" },
        { id: "energy", label: "能量密度" },
      ],
      relations: [],
      plots: [],
      geometry: [],
    } as unknown as ContentModel;
    const dir = direction(["s1", "s2", "s3"]);
    expect(planComparisonScenes(dir, content, flow, components).size).toBe(0);
  });

  it("timeline 与流程图同时存在时仍走时间轴", () => {
    const content = {
      kind: "procedural",
      layout: "timeline",
      steps: [
        { id: "s1", kind: "reason", description: "第一步。" },
        { id: "s2", kind: "reason", description: "第二步。" },
      ],
      entities: [],
      relations: [],
      plots: [],
      geometry: [],
    } as unknown as ContentModel;
    const dir = direction(["s1", "s2"]);
    expect(planTimelineScenes(dir, content, flow, components).size).toBe(1);
    expect(procedureSceneIds(dir, content, flow, components).size).toBe(0);
  });
});
