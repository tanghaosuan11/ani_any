import { describe, expect, it } from "vitest";
import type { Scene, SceneDocument } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { buildTimeline, compileDocument } from "../src/index";

function scene(): Scene {
  return {
    id: "s1",
    layout: { template: "center" },
    nodes: [{ id: "n1", componentType: "text", props: { text: "x" } }],
    beats: [{ id: "b1", narration: { text: "一" }, timeline: [] }],
    animation: {
      schemaVersion: "animation-plan/1",
      id: "ap",
      actions: [
        { kind: "show", target: { kind: "node", id: "n1" }, at: 100, duration: 200 },
        { kind: "tween", target: { kind: "node", id: "n1" }, property: "rotate", keyframes: [{ at: 300, value: 0 }, { at: 600, value: 90 }] },
        { kind: "highlight", target: { kind: "node", id: "n1" }, style: "box", at: 700, duration: 100 },
        { kind: "move", target: { kind: "node", id: "n1" }, to: { x: 10, y: 20 }, at: 800, duration: 100 },
      ],
    },
  };
}

describe("AnimationPlan 编译", () => {
  it("actions 转成场景时间轴", () => {
    const { entries, duration, sceneSpans } = buildTimeline([scene()], new Map());
    const show = entries.find((e) => e.kind === "show" && e.nodeId === "s1:n1")!;
    expect(show).toMatchObject({ at: 100, duration: 200 });
    const tween = entries.find((e) => e.kind === "tween" && e.nodeId === "s1:n1")!;
    expect(tween.kind === "tween" && tween.keyframes.map((k) => k.at)).toEqual([300, 600]);
    const highlight = entries.find((e) => e.kind === "highlight" && e.nodeId === "s1:n1")!;
    expect(highlight).toMatchObject({ style: "box", at: 700, duration: 100 });
    const move = entries.find((e) => e.kind === "move" && e.nodeId === "s1:n1")!;
    expect(move).toMatchObject({ to: { x: 10, y: 20 }, at: 800, duration: 100 });
    // 旁白只有 600ms，动画到 900ms → 场景/总时长扩展到 900。
    expect(duration).toBe(900);
    expect(sceneSpans[0]!.end).toBe(900);
  });

  it("compile 后进入 playable", () => {
    const doc: SceneDocument = {
      schemaVersion: "2.0",
      id: "doc",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [scene()],
    };
    const artifact = compileDocument(doc, {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components: {
        schemaVersion: "component-snapshot/1",
        id: "cs",
        targetProfile: "web",
        components: [textRecipe("text", { implements: ["visual.text"] })],
        contentHash: "h",
      },
      limits: {},
    });
    expect(artifact.ok).toBe(true);
    const playable = JSON.parse(artifact.playable);
    expect(playable.timeline.some((e: { kind: string; nodeId?: string }) => e.kind === "tween" && e.nodeId === "s1:n1")).toBe(true);
  });

  it("非法目标 → compile ok=false", () => {
    const bad = scene();
    bad.animation = { schemaVersion: "animation-plan/1", id: "ap", actions: [{ kind: "show", target: { kind: "node", id: "ghost" }, at: 0 }] };
    const doc: SceneDocument = {
      schemaVersion: "2.0",
      id: "doc",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [bad],
    };
    const artifact = compileDocument(doc, {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components: {
        schemaVersion: "component-snapshot/1",
        id: "cs",
        targetProfile: "web",
        components: [textRecipe("text", { implements: ["visual.text"] })],
        contentHash: "h",
      },
      limits: {},
    });
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((i) => i.message.includes("动画动作目标不存在"))).toBe(true);
  });
});
