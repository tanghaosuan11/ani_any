import { describe, expect, it } from "vitest";
import type { PlayableDocument, SceneDocument } from "@aniany/contracts";
import { equationRecipe } from "@aniany/components";
import { textRecipe } from "@aniany/contracts/testing";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "@aniany/engine";

function derivationDoc(): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "derivation",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "derivation" },
        nodes: [
          { id: "title", beatId: "b1", componentType: "text", props: { text: "01 · 解方程", styleToken: "text.title" }, layoutIntent: { region: "title" } },
          { id: "n-b1", beatId: "b1", componentType: "equation", props: { latex: "2x + 3 = 7" } },
          { id: "n-b2", beatId: "b2", componentType: "equation", props: { latex: "2x = 7 - 3" } },
        ],
        beats: [
          { id: "b1", narration: { text: "看方程" }, timeline: [] },
          { id: "b2", narration: { text: "移项" }, timeline: [] },
        ],
      },
    ],
  };
}

function compile(): PlayableDocument {
  const artifact = compileDocument(derivationDoc(), {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components: {
      schemaVersion: "component-snapshot/1",
      id: "cs",
      targetProfile: "web",
      components: [textRecipe("text", { implements: ["visual.text"] }), equationRecipe()],
      contentHash: "cs",
    },
    limits: {},
    viewport: { width: 1920, height: 1080 },
  });
  expect(artifact.issues.filter((i) => i.severity === "error")).toEqual([]);
  return JSON.parse(artifact.playable) as PlayableDocument;
}

describe("推导板书端到端（compile）", () => {
  it("一屏放得下的累积幕（推导板书）不产生相机轨道", () => {
    expect(compile().camera).toBeUndefined();
  });

  it("1080p 下 uiScale 为 1.8", () => {
    expect(compile().uiScale).toBeCloseTo(1.8);
  });

  it("标题常驻，同项从上行飞下", () => {
    const playable = compile();
    const timeline = playable.timeline;
    expect(timeline.some((e) => e.kind === "hide" && e.nodeId === "s1:title")).toBe(false);
    expect(timeline.some((e) => e.kind === "hide" && e.nodeId === "s1:n-b1")).toBe(false);
    expect(timeline.some((e) => e.kind === "tween" && e.nodeId === "s1:n-b1" && e.property === "opacity")).toBe(true);

    const moves = timeline.filter((e) => e.kind === "move" && e.nodeId.startsWith("s1:n-b2#"));
    expect(moves.length).toBeGreaterThan(0);
    for (const move of moves) {
      if (move.kind !== "move") continue;
      // 起点在上一行（局部坐标纵向为负），终点回到本行。
      expect(move.from!.y).toBeLessThan(0);
      expect(move.to.y).toBe(0);
    }
  });
});
