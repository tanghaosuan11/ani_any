import { describe, expect, it } from "vitest";
import type { BeatPlan, ComponentSnapshot, VisualCatalog } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { goldenCases } from "../../../tests/fixtures/golden";
import { resolveBeatVisual } from "../src/visual-resolver";

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs",
  targetProfile: "web",
  components: [
    textRecipe("text", { implements: ["visual.text"] }),
    textRecipe("steps", { implements: ["visual.steps"] }),
    textRecipe("flowchart", { implements: ["visual.flow"] }),
  ],
  contentHash: "cs",
};

const catalog: VisualCatalog = {
  entries: [
    { capability: "visual.text", slot: "beat.primary" },
    { capability: "visual.steps", slot: "beat.primary" },
    { capability: "visual.flow", slot: "scene.main" },
  ],
};

function beat(requiredCapabilities: string[]): BeatPlan {
  return {
    id: "b1",
    contentStepRef: "s1",
    semanticRefs: [],
    visual: { requiredCapabilities, preferredCapabilities: [], emphasisRefs: [] },
    narration: { text: "甲", sentences: ["甲"], claimRefs: [], semanticRefs: [] },
    interactionIntents: [],
  };
}

function context(notes: string[], withCatalog?: VisualCatalog) {
  return {
    components,
    contentModel: goldenCases[0]!.contentModel,
    composeProps: (_beat: BeatPlan, componentType: string) =>
      componentType === "steps" ? { items: ["甲"] } : undefined,
    hasFigurePlans: false,
    sceneIndex: 0,
    beatIndex: 0,
    capabilityGaps: [],
    notes,
    ...(withCatalog ? { visualCatalog: withCatalog } : {}),
  };
}

describe("画面解析器：按槽位过滤主画面能力", () => {
  it("侧栏能力不占主画面，选 steps", () => {
    const notes: string[] = [];
    const node = resolveBeatVisual(beat(["visual.flow", "visual.steps"]), context(notes, catalog));
    expect(node?.componentType).toBe("steps");
    expect(notes).toContain("visual.steps → steps");
    expect(notes).not.toContain("visual.flow → flowchart");
  });

  it("没有目录时保持现有行为（按导演给的顺序）", () => {
    const notes: string[] = [];
    resolveBeatVisual(beat(["visual.flow", "visual.steps"]), context(notes));
    expect(notes).toContain("visual.flow → flowchart");
  });

  it("目录里没有主画面能力时退回文字", () => {
    const notes: string[] = [];
    const node = resolveBeatVisual(beat(["visual.flow"]), context(notes, catalog));
    expect(node?.componentType).toBe("text");
    expect(notes).toContain("visual.text → text");
  });

  it("加一个假能力只改目录：解析器自动选中新组件", () => {
    const notes: string[] = [];
    const fakeCatalog: VisualCatalog = {
      entries: [...catalog.entries, { capability: "visual.fake", slot: "beat.primary" }],
    };
    const fakeComponents: ComponentSnapshot = {
      ...components,
      components: [...components.components, textRecipe("fake", { implements: ["visual.fake"] })],
    };
    const node = resolveBeatVisual(beat(["visual.fake"]), {
      ...context(notes, fakeCatalog),
      components: fakeComponents,
      composeProps: (_beat: BeatPlan, componentType: string) => (componentType === "fake" ? { text: "甲" } : undefined),
    });
    expect(node?.componentType).toBe("fake");
    expect(notes).toContain("visual.fake → fake");
  });
});
