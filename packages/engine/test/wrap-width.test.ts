import { describe, expect, it } from "vitest";
import type { ComponentRecipe, SceneDocument } from "@aniany/contracts";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "../src/index";

/** 记录 measure / expand 收到的换行宽度的探针组件。 */
function probe(seen: { measure?: number; expand?: number }): ComponentRecipe {
  return {
    type: "probe",
    version: "1",
    propsSchema: { parse: (input: unknown) => input },
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "text"],
    semanticCategory: "text",
    implements: ["visual.text"],
    measure(_props, ctx) {
      seen.measure = ctx?.maxWidth;
      return { width: 100, height: 30 };
    },
    expand(_props, ctx) {
      seen.expand = ctx.maxWidth;
      return { kind: "leaf", id: ctx.ref("root"), shape: { kind: "text", runs: [{ text: "x" }] }, paint: [] };
    },
  };
}

function doc(): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "wrap",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n-b1", componentType: "probe", props: {} }],
        beats: [{ id: "b1", narration: { text: "一" }, timeline: [] }],
      },
    ],
  };
}

describe("换行宽度：测量与展开同源", () => {
  it("measure 与 expand 收到同一宽度", () => {
    const seen: { measure?: number; expand?: number } = {};
    compileDocument(doc(), {
      themePreset: "classroom",
      measurerProfile: FONT_METRICS_PROFILE,
      layoutEngine: { id: "stack", version: "1" },
      components: { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: [probe(seen)], contentHash: "cs" },
      limits: {},
      viewport: { width: 1920, height: 1080 },
    });
    // 安全区左右各 6%：(1920 − 2 × 115) / (1.8 × 0.8)
    expect(seen.measure).toBeCloseTo((1920 - 2 * Math.round(1920 * 0.06)) / 1.44);
    expect(seen.expand).toBe(seen.measure);
  });

  it("board 换行宽度与最后一次测量一致", () => {
    const board: { measure?: number; expand?: number } = {};
    const card: { measure?: number; expand?: number } = {};
    const boardProbe = { ...probe(board), type: "board-probe" };
    const document = doc();
    document.scenes[0] = {
      ...document.scenes[0]!,
      layout: { template: "board" },
      nodes: [
        { id: "board", componentType: "board-probe", props: {}, layoutIntent: { region: "board" } },
        { id: "n-b1", componentType: "probe", props: {} },
      ],
    };
    compileDocument(document, {
      themePreset: "classroom",
      measurerProfile: FONT_METRICS_PROFILE,
      layoutEngine: { id: "stack", version: "1" },
      components: { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: [boardProbe, probe(card)], contentHash: "cs" },
      limits: {},
      viewport: { width: 1920, height: 1080 },
    });
    expect(board.expand).toBe(board.measure);
    expect(card.expand).toBe(card.measure);
  });
});
