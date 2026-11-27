import { describe, expect, it } from "vitest";
import type { ComponentSnapshot, ContentModel, DirectionPlan } from "@aniany/contracts";
import { planTimelineScenes } from "../src/composition-timeline";

const components = {
  schemaVersion: "component-snapshot/1",
  id: "cs-test",
  targetProfile: "web",
  contentHash: "h",
  components: [
    {
      type: "timeline",
      version: "1",
      propsSchema: { parse: (value: unknown) => value },
      measurementCapability: "measure.text",
      rendererCapabilities: ["renderer.web"],
      semanticCategory: "timeline",
      implements: ["visual.timeline"],
      expand: () => ({ kind: "group", children: [] }),
    },
  ],
} as unknown as ComponentSnapshot;

const content = {
  kind: "narrative",
  layout: "timeline",
  steps: [
    { id: "s1", kind: "reason", description: "起点：隋代设进士科。" },
    { id: "s2", kind: "reason", description: "唐代：常科与殿试逐步完备。" },
    { id: "s3", kind: "reason", description: "清末：1905 年废除科举。" },
    { id: "s4", kind: "conclusion", description: "总结。" },
  ],
  plots: [],
  geometry: [],
} as unknown as ContentModel;

const direction = {
  scenes: [
    {
      id: "scene-1",
      beats: [
        { id: "b1", contentStepRef: "s1", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] }, interactionIntents: [] },
        { id: "b2", contentStepRef: "s2", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] }, interactionIntents: [] },
        { id: "b3", contentStepRef: "s3", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] }, interactionIntents: [] },
        { id: "b4", contentStepRef: "s4", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] }, interactionIntents: [] },
      ],
    },
  ],
} as unknown as DirectionPlan;

describe("时间轴幕组装", () => {
  it("同幕事件收进一张时间轴", () => {
    const scenes = planTimelineScenes(direction, content, undefined, components);
    const scene = scenes.get("scene-1")!;
    expect(scene.node.componentType).toBe("timeline");
    expect((scene.node.props.events as Array<{ id: string }>).map((event) => event.id)).toEqual(["s1", "s2", "s3"]);
  });

  it("首拍收起事件，逐拍显示", () => {
    const scene = planTimelineScenes(direction, content, undefined, components).get("scene-1")!;
    expect(scene.partChanges.get("b1")).toEqual(
      expect.arrayContaining([
        { part: "timeline-scene-1#event-s2", action: "hide", sentence: 0, group: 0 },
        { part: "timeline-scene-1#event-s1", action: "show", sentence: 0, group: 0 },
      ])
    );
    expect(scene.partChanges.get("b2")).toEqual(
      expect.arrayContaining([{ part: "timeline-scene-1#event-s2", action: "show", sentence: 0, group: 0 }])
    );
  });

  it("当前事件获得聚光灯", () => {
    const scene = planTimelineScenes(direction, content, undefined, components).get("scene-1")!;
    expect(scene.spotlight.get("b2")).toEqual(["timeline-scene-1#event-s2"]);
  });

  it("结论拍点亮整条时间轴", () => {
    const scene = planTimelineScenes(direction, content, undefined, components).get("scene-1")!;
    expect(scene.spotlight.get("b4")).toEqual([
      "timeline-scene-1#event-s1",
      "timeline-scene-1#event-s2",
      "timeline-scene-1#event-s3",
    ]);
  });

  it("选择交互幕保持原路径", () => {
    const withInteraction = structuredClone(direction) as DirectionPlan;
    withInteraction.scenes[0]!.beats[0]!.interactionIntents.push({
      id: "i1",
      beatRef: "b1",
      purpose: "check-understanding",
      learnerAction: "choose",
      targetRefs: [],
      requiredCapabilities: ["interaction.choice"],
    });
    expect(planTimelineScenes(withInteraction, content, undefined, components).size).toBe(0);
  });

  it("配对交互不阻止时间轴", () => {
    const withInteraction = structuredClone(direction) as DirectionPlan;
    withInteraction.scenes[0]!.beats[0]!.interactionIntents.push({
      id: "i1",
      beatRef: "b1",
      purpose: "guided-practice",
      learnerAction: "choose",
      targetRefs: [],
      requiredCapabilities: ["interaction.match"],
    });
    expect(planTimelineScenes(withInteraction, content, undefined, components).size).toBe(1);
  });

  it("非 timeline 请求不进入", () => {
    expect(planTimelineScenes(direction, { ...content, layout: "table" } as ContentModel, undefined, components).size).toBe(0);
  });
});
