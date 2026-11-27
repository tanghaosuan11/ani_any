import { describe, expect, it } from "vitest";
import type { ComponentSnapshot, ContentModel, DirectionPlan } from "@aniany/contracts";
import { planComparisonScenes } from "../src/composition-compare";

const components = {
  schemaVersion: "component-snapshot/1",
  id: "cs-test",
  targetProfile: "web",
  contentHash: "h",
  components: [
    {
      type: "compare",
      version: "1",
      propsSchema: { parse: (value: unknown) => value },
      measurementCapability: "measure.text",
      rendererCapabilities: ["renderer.web"],
      semanticCategory: "compare",
      implements: ["visual.compare"],
      expand: () => ({ kind: "group", children: [] }),
    },
  ],
} as unknown as ComponentSnapshot;

const content = {
  kind: "comparative",
  entities: [
    { id: "li", label: "锂电池" },
    { id: "lead", label: "铅酸电池" },
    { id: "energy", label: "能量密度" },
    { id: "cost", label: "成本" },
  ],
  steps: [
    { id: "s1", kind: "reason", description: "比较电池应综合能量密度、成本。" },
    { id: "s2", kind: "reason", description: "锂电池的主要优势是能量密度高；主要短板是成本较高。" },
    { id: "s3", kind: "reason", description: "铅酸电池的主要优势是成本低；主要短板是能量密度低。" },
    { id: "s4", kind: "reason", description: "按场景选择：重视能量密度选锂电，重视成本选铅酸。" },
    { id: "s5", kind: "conclusion", description: "总结。" },
  ],
  plots: [],
  geometry: [],
} as unknown as ContentModel;

const direction = {
  scenes: [
    {
      id: "scene-1",
      beats: ["s1", "s2", "s3", "s4", "s5"].map((step, index) => ({
        id: `b${index + 1}`,
        contentStepRef: step,
        visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] },
        interactionIntents: [],
      })),
    },
  ],
} as unknown as DirectionPlan;

describe("对比幕组装", () => {
  it("同幕对象收进一张对比栏", () => {
    const scene = planComparisonScenes(direction, content, undefined, components).get("scene-1")!;
    expect(scene.node.componentType).toBe("compare");
    expect(scene.node.props.mode).toBe("matrix");
    expect((scene.node.props.columns as Array<{ title: string }>).map((column) => column.title)).toEqual(["锂电池", "铅酸电池"]);
    expect(scene.node.props.dimensions).toEqual(["能量密度", "成本"]);
  });

  it("有结构化矩阵时按维度排布", () => {
    const withTable = {
      ...content,
      comparison: {
        dimensions: ["能量密度", "成本"],
        columns: [
          { ref: "li", label: "锂电池", values: [{ dimension: "能量密度", text: "高" }, { dimension: "成本", text: "较高" }] },
          { ref: "lead", label: "铅酸电池", values: [{ dimension: "能量密度", text: "低" }, { dimension: "成本", text: "低" }] },
        ],
      },
    } as unknown as ContentModel;
    const scene = planComparisonScenes(direction, withTable, undefined, components).get("scene-1")!;
    expect(scene.node.props).toMatchObject({
      mode: "dimensions",
      dimensions: ["能量密度", "成本"],
      values: [
        ["高", "低"],
        ["较高", "低"],
      ],
    });
  });

  it("只有一个对象有值的维度不显示", () => {
    const withTable = {
      ...content,
      comparison: {
        dimensions: ["能量密度", "成本", "安全性"],
        columns: [
          { ref: "li", label: "锂电池", values: [{ dimension: "能量密度", text: "高" }, { dimension: "成本", text: "较高" }, { dimension: "安全性", text: "风险" }] },
          { ref: "lead", label: "铅酸电池", values: [{ dimension: "能量密度", text: "低" }, { dimension: "成本", text: "低" }] },
        ],
      },
    } as unknown as ContentModel;
    const scene = planComparisonScenes(direction, withTable, undefined, components).get("scene-1")!;
    expect(scene.node.props).toMatchObject({
      mode: "dimensions",
      dimensions: ["能量密度", "成本"],
      values: [["高", "低"], ["较高", "低"]],
    });
  });

  it("维度步骤回退到矩阵列", () => {
    const withTable = {
      ...content,
      comparison: {
        dimensions: ["能量密度", "成本"],
        columns: [
          { ref: "li", label: "锂电池", values: [{ dimension: "能量密度", text: "高" }, { dimension: "成本", text: "较高" }] },
          { ref: "lead", label: "铅酸电池", values: [{ dimension: "能量密度", text: "低" }, { dimension: "成本", text: "低" }] },
        ],
      },
    } as unknown as ContentModel;
    const dimensionDirection = {
      scenes: [
        {
          id: "scene-1",
          beats: ["s1", "s4"].map((step, index) => ({
            id: `b${index + 1}`,
            contentStepRef: step,
            visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] },
            interactionIntents: [],
          })),
        },
      ],
    } as unknown as DirectionPlan;
    const scene = planComparisonScenes(dimensionDirection, withTable, undefined, components).get("scene-1")!;
    expect(scene.node.props).toMatchObject({
      mode: "dimensions",
      rowFocus: true,
      columns: [{ title: "锂电池" }, { title: "铅酸电池" }],
      values: [["高", "低"], ["较高", "低"]],
    });
  });

  it("旁白点名一个对象时聚焦该列", () => {
    const withTable = {
      ...content,
      comparison: {
        dimensions: ["能量密度", "成本"],
        columns: [
          { ref: "li", label: "锂电池", values: [{ dimension: "能量密度", text: "高" }, { dimension: "成本", text: "较高" }] },
          { ref: "lead", label: "铅酸电池", values: [{ dimension: "能量密度", text: "低" }, { dimension: "成本", text: "低" }] },
        ],
      },
    } as unknown as ContentModel;
    const dimensionDirection = {
      scenes: [
        {
          id: "scene-1",
          beats: ["s1", "s4"].map((step, index) => ({
            id: `b${index + 1}`,
            contentStepRef: step,
            narration: { text: index === 0 ? "锂电池能量密度更高。" : "按场景选择。" },
            visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] },
            interactionIntents: [],
          })),
        },
      ],
    } as unknown as DirectionPlan;
    const scene = planComparisonScenes(dimensionDirection, withTable, undefined, components).get("scene-1")!;
    expect(scene.spotlight.get("b1")).toContain("compare-scene-1#column-li");
    expect(scene.spotlight.get("b1")).not.toContain("compare-scene-1#column-lead");
  });

  it("矩阵底注在结论拍出现", () => {
    const rowContent = {
      ...content,
      comparison: {
        dimensions: ["能量密度", "成本"],
        columns: [
          { ref: "li", label: "锂电池", values: [{ dimension: "能量密度", text: "高" }, { dimension: "成本", text: "较高" }] },
          { ref: "lead", label: "铅酸电池", values: [{ dimension: "能量密度", text: "低" }, { dimension: "成本", text: "低" }] },
        ],
      },
      steps: [
        { id: "s1", kind: "reason", description: "能量密度：锂电池高、铅酸电池低。" },
        { id: "s2", kind: "reason", description: "成本：锂电池较高、铅酸电池低。" },
        { id: "s3", kind: "conclusion", description: "总结。" },
      ],
    } as unknown as ContentModel;
    const rowDirection = {
      scenes: [
        {
          id: "scene-1",
          beats: ["s1", "s2", "s3"].map((step, index) => ({
            id: `b${index + 1}`,
            contentStepRef: step,
            narration: { text: index === 2 ? "总结。" : step },
            visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] },
            interactionIntents: [],
          })),
        },
      ],
    } as unknown as DirectionPlan;
    const scene = planComparisonScenes(rowDirection, rowContent, undefined, components).get("scene-1")!;
    expect(scene.node.props).toMatchObject({ mode: "dimensions", rowFocus: true });
    expect(scene.partChanges.get("b1")).toEqual([
      { part: "compare-scene-1#footer", action: "hide", sentence: 0, group: 0 },
    ]);
    expect(scene.partChanges.get("b3")).toEqual([
      { part: "compare-scene-1#footer", action: "show", sentence: 0, group: 0 },
    ]);
  });

  it("矩阵行不做逐行显隐", () => {
    const rowContent = {
      ...content,
      comparison: {
        dimensions: ["能量密度", "成本"],
        columns: [
          { ref: "li", label: "锂电池", values: [{ dimension: "能量密度", text: "高" }, { dimension: "成本", text: "较高" }] },
          { ref: "lead", label: "铅酸电池", values: [{ dimension: "能量密度", text: "低" }, { dimension: "成本", text: "低" }] },
        ],
      },
      steps: [
        { id: "s1", kind: "reason", description: "能量密度：锂电池高、铅酸电池低。" },
        { id: "s2", kind: "reason", description: "成本：锂电池较高、铅酸电池低。" },
        { id: "s3", kind: "conclusion", description: "总结。" },
      ],
    } as unknown as ContentModel;
    const rowDirection = {
      scenes: [
        {
          id: "scene-1",
          beats: ["s1", "s2", "s3"].map((step, index) => ({
            id: `b${index + 1}`,
            contentStepRef: step,
            visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] },
            interactionIntents: [],
          })),
        },
      ],
    } as unknown as DirectionPlan;
    const scene = planComparisonScenes(rowDirection, rowContent, undefined, components).get("scene-1")!;
    const changed = [...scene.partChanges.values()].flat().map((change) => change.part);
    expect(changed.some((part) => part.includes("#row-"))).toBe(false);
  });

  it("维度、栏与底注逐拍出现", () => {
    const scene = planComparisonScenes(direction, content, undefined, components).get("scene-1")!;
    expect(scene.partChanges.get("b1")).toEqual(
      expect.arrayContaining([
        { part: "compare-scene-1#dimensions", action: "show", sentence: 0, group: 0 },
        { part: "compare-scene-1#column-s2", action: "hide", sentence: 0, group: 0 },
      ])
    );
    expect(scene.partChanges.get("b2")).toEqual(
      expect.arrayContaining([{ part: "compare-scene-1#column-s2", action: "show", sentence: 0, group: 0 }])
    );
    expect(scene.partChanges.get("b3")).toEqual(
      expect.arrayContaining([{ part: "compare-scene-1#column-s3", action: "show", sentence: 0, group: 0 }])
    );
    expect(scene.spotlight.get("b2")).toEqual(["compare-scene-1#dimensions", "compare-scene-1#column-s2"]);
    expect(scene.partChanges.get("b4")).toEqual(
      expect.arrayContaining([{ part: "compare-scene-1#footer", action: "show", sentence: 0, group: 0 }])
    );
    expect(scene.spotlight.get("b5")).toEqual([
      "compare-scene-1#dimensions",
      "compare-scene-1#column-s2",
      "compare-scene-1#column-s3",
      "compare-scene-1#footer",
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
    expect(planComparisonScenes(withInteraction, content, undefined, components).size).toBe(0);
  });

  it("非比较课不进入", () => {
    expect(planComparisonScenes(direction, { ...content, kind: "narrative" } as ContentModel, undefined, components).size).toBe(0);
  });
});
