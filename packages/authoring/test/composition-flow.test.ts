import { describe, expect, it } from "vitest";
import type { DirectionPlan, FlowChart } from "@aniany/contracts";
import { planFlowScenes } from "../src/composition-flow";

const chart: FlowChart = {
  nodes: [
    { id: "g", kind: "given", text: "已知", stepRef: "s1" },
    { id: "t", kind: "step", text: "计算", stepRef: "s2" },
    { id: "x", kind: "wrong", text: "易错", stepRef: "s2" },
    { id: "r", kind: "result", text: "结论", stepRef: "s3" },
  ],
  edges: [
    { id: "e1", from: "g", to: "t" },
    { id: "e2", from: "t", to: "x" },
    { id: "e3", from: "t", to: "r" },
  ],
};

const plan = {
  scenes: [
    {
      id: "scene-1",
      beats: [
        { id: "b1", contentStepRef: "s1", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] } },
        { id: "b2", contentStepRef: "s2", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] } },
      ],
    },
    {
      id: "scene-2",
      beats: [{ id: "b3", contentStepRef: "s3", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] } }],
    },
  ],
} as unknown as DirectionPlan;

describe("流程图分幕", () => {
  it("每幕传完整 chart，布局不随幕变化", () => {
    const scenes = planFlowScenes(plan, chart, "flowchart", () => "board");
    expect(scenes.get("scene-1")?.placement).toBe("aside");
    expect(scenes.get("scene-1")?.node.props).toMatchObject({ nodes: chart.nodes, edges: chart.edges, compact: true, mode: "solve" });
    expect(scenes.get("scene-2")?.node.props).toMatchObject({ nodes: chart.nodes, edges: chart.edges, compact: true, mode: "solve" });
  });

  it("flow 模板把流程图放主画面", () => {
    const scenes = planFlowScenes(plan, chart, "flowchart", () => "flow", "procedure");
    const scene = scenes.get("scene-1")!;
    expect(scene.placement).toBe("main");
    expect(scene.node.layoutIntent).toEqual({ region: "content" });
    expect(scene.node.props).toMatchObject({ nodes: chart.nodes, edges: chart.edges, compact: false, mode: "procedure" });
  });

  it("首拍隐藏未出现部件，再逐拍显示节点", () => {
    const scenes = planFlowScenes(plan, chart, "flowchart", () => "board");
    const first = scenes.get("scene-1")!.partChanges.get("b1")!;
    expect(first).toEqual(expect.arrayContaining([
      { part: "flow-scene-1#n-t", action: "hide", sentence: 0, group: 0 },
      { part: "flow-scene-1#n-r", action: "hide", sentence: 0, group: 0 },
      { part: "flow-scene-1#n-g", action: "show", sentence: 0, group: 0 },
    ]));
    expect(scenes.get("scene-1")!.partChanges.get("b2")).toEqual(
      expect.arrayContaining([
        { part: "flow-scene-1#n-t", action: "show", sentence: 0, group: 0 },
        { part: "flow-scene-1#n-x", action: "show", sentence: 0, group: 1 },
      ])
    );
  });

  it("每一步的每个 beat 都突出对应节点", () => {
    const scenes = planFlowScenes(plan, chart, "flowchart", () => "board");
    expect(scenes.get("scene-1")!.spotlight.get("b1")).toEqual(["flow-scene-1#n-g", "flow-scene-1#a-e1"]);
    expect(scenes.get("scene-1")!.spotlight.get("b2")).toEqual(
      expect.arrayContaining(["flow-scene-1#n-t", "flow-scene-1#n-x", "flow-scene-1#x-x"])
    );
  });

  it("没有流程节点的幕退回普通画面", () => {
    const extended = structuredClone(plan) as DirectionPlan;
    extended.scenes.push({
      id: "scene-3",
      beats: [{ id: "b4", contentStepRef: "s4", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] } }],
    } as unknown as DirectionPlan["scenes"][number]);
    const scenes = planFlowScenes(extended, chart, "flowchart", () => "board");
    expect(scenes.has("scene-3")).toBe(false);
  });

  it("结论拍没有新节点时点亮整图", () => {
    const withSummary = structuredClone(plan) as DirectionPlan;
    withSummary.scenes[0]!.beats.push({ id: "b3", contentStepRef: "s4", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] } } as unknown as DirectionPlan["scenes"][number]["beats"][number]);
    const scenes = planFlowScenes(withSummary, chart, "flowchart", () => "flow");
    expect(scenes.get("scene-1")!.spotlight.get("b3")).toEqual(
      expect.arrayContaining(["flow-scene-1#n-g", "flow-scene-1#a-e1", "flow-scene-1#n-r"])
    );
  });

  it("第二幕只显示新节点，旧节点不重复出现", () => {
    const scenes = planFlowScenes(plan, chart, "flowchart", () => "board");
    const first = scenes.get("scene-2")!.partChanges.get("b3")!;
    expect(first).toEqual(expect.arrayContaining([{ part: "flow-scene-2#n-r", action: "show", sentence: 0, group: 0 }]));
    expect(first.some((change) => change.part === "flow-scene-2#n-g" && change.action === "show")).toBe(false);
  });
});
