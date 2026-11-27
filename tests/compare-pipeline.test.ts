import { describe, expect, it } from "vitest";
import type { ContentModel, DirectionPlan } from "@aniany/contracts";
import { defineCompositionStage } from "@aniany/authoring";
import { generalProfile } from "@aniany/domains/profiles";
import { compileDocument } from "@aniany/engine";

const content = {
  kind: "comparative",
  frame: { intent: "compare", contentKind: "comparative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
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
  material: [],
  claims: [],
  relations: [],
  plots: [],
  geometry: [],
  assumptions: [],
  uncertainties: [],
} as unknown as ContentModel;

const direction = {
  schemaVersion: "direction-plan/1",
  id: "dp",
  contentModelRef: "cm",
  scenes: [
    {
      id: "scene-1",
      role: "develop",
      beats: ["s1", "s2", "s3", "s4", "s5"].map((step, index) => ({
        id: `b${index + 1}`,
        contentStepRef: step,
        semanticRefs: [],
        visual: { requiredCapabilities: ["visual.steps"], preferredCapabilities: [], emphasisRefs: [] },
        narration: { text: `第 ${index + 1} 段`, sentences: [], claimRefs: [], semanticRefs: [] },
        interactionIntents: [],
      })),
    },
  ],
  diagnostics: [],
} as unknown as DirectionPlan;

describe("对比栏端到端", () => {
  it("同一幕生成一张对比栏并可编译", async () => {
    const stage = defineCompositionStage({
      components: generalProfile.components,
      layoutPolicy: generalProfile.domainPack.composition.layout,
      composeProps: generalProfile.domainPack.composition.composeProps,
      visualCatalog: generalProfile.visualCatalog,
    });
    const out = await stage.execute(undefined as never, {
      directionPlan: direction,
      contentModel: content,
      components: generalProfile.components,
      patterns: [],
    });
    if (out.status !== "succeeded") throw new Error("composition 失败");
    const scene = out.output.document.scenes[0]!;
    expect(scene.layout.template).toBe("center");
    expect(scene.nodes.map((node) => node.componentType)).toEqual(["compare"]);
    const columns = scene.nodes[0]!.props.columns as Array<{ title: string; points: string[] }>;
    expect(columns.map((column) => column.title)).toEqual(["锂电池", "铅酸电池"]);
    expect(columns[0]!.points).toContain("优势：能量密度高");
    expect(scene.beats.find((beat) => beat.id === "b2")?.partChanges).toEqual(
      expect.arrayContaining([{ part: "compare-scene-1#column-s2", action: "show", sentence: 0, group: 0 }])
    );
    expect(out.output.compositionReport.selectionNotes).toContain("scene-1：对比栏 2 栏");
    expect(compileDocument(out.output.document, generalProfile.compileSettings).ok).toBe(true);
  });
});
