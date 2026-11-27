import { describe, expect, it } from "vitest";
import type { ComponentSnapshot, SceneDocument } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { compileDocument } from "../src/index";

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-board-switch",
  targetProfile: "web",
  components: [textRecipe("text", { implements: [] })],
  contentHash: "h",
};

function doc(): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "doc-board-switch",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "scene-1",
        layout: { template: "board", widthBudget: "viewport" },
        nodes: [
          { id: "material", beatId: "b1", componentType: "text", props: { text: "原题" }, layoutIntent: { region: "board" } },
          { id: "content", beatId: "b2", componentType: "text", props: { text: "讲解" }, layoutIntent: { region: "content" } },
        ],
        beats: [
          { id: "b1", narration: { text: "先读题" }, timeline: [] },
          { id: "b2", narration: { text: "再讲解" }, timeline: [] },
        ],
        animation: {
          schemaVersion: "animation-plan/1",
          id: "ap-1",
          actions: [
            { kind: "hide", target: { kind: "node", id: "material" }, at: 1000 },
            { kind: "show", target: { kind: "node", id: "content" }, at: 1000 },
          ],
        },
      },
    ],
  };
}

describe("单幕 Board 切换探针", () => {
  it("同一 Scene 用 show/hide 切换题板与讲解", () => {
    const artifact = compileDocument(doc(), {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components,
      limits: {},
    });
    expect(artifact.ok).toBe(true);
    expect(artifact.issues.filter((issue) => issue.code === "COMPILE_LAYOUT")).toEqual([]);
  });
});
