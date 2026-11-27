import { describe, expect, it } from "vitest";
import type { ContentModel, DirectionPlan } from "@aniany/contracts";
import { defineCompositionStage } from "@aniany/authoring";
import { generalProfile } from "@aniany/domains/profiles";
import { compileDocument } from "@aniany/engine";

const content = {
  kind: "narrative",
  layout: "timeline",
  frame: { intent: "summarize", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
  steps: [
    { id: "s1", kind: "reason", description: "起点：隋代设进士科。" },
    { id: "s2", kind: "reason", description: "唐代：常科与殿试逐步完备。" },
    { id: "s3", kind: "reason", description: "清末：1905 年废除科举。" },
    { id: "s4", kind: "conclusion", description: "总结。" },
  ],
  material: [],
  entities: [],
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
      beats: ["s1", "s2", "s3", "s4"].map((step, index) => ({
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

describe("时间轴端到端", () => {
  it("同一幕生成一张时间轴并可编译", async () => {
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
    expect(scene.nodes.map((node) => node.componentType)).toEqual(["timeline"]);
    expect((scene.nodes[0]!.props.events as Array<{ id: string }>).map((event) => event.id)).toEqual(["s1", "s2", "s3"]);
    expect(scene.beats.find((beat) => beat.id === "b2")?.partChanges).toEqual(
      expect.arrayContaining([{ part: "timeline-scene-1#event-s2", action: "show", sentence: 0, group: 0 }])
    );
    expect(out.output.compositionReport.selectionNotes).toContain("scene-1：时间轴 3 个事件");
    expect(compileDocument(out.output.document, generalProfile.compileSettings).ok).toBe(true);
  });
});
