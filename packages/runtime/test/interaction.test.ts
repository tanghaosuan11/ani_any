import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "../src/index";

/** 界面层一张卡片：0 出现、1000 起缩小、1500 隐藏；按钮在 1500 出现；交互冻结在 999。 */
const playable = JSON.stringify({
  schemaVersion: "playable/2",
  documentId: "d",
  theme: { id: "classroom" },
  scene: { root: { kind: "group", id: "scene:s1", children: [] } },
  ui: {
    root: {
      kind: "group",
      children: [
        { kind: "group", id: "ui:card", children: [{ kind: "leaf", id: "ui:card#t", shape: { kind: "text", runs: [{ text: "知识点" }] }, paint: [] }] },
        { kind: "leaf", id: "ui:entry", shape: { kind: "rect", size: { width: 10, height: 10 } }, paint: [] },
      ],
    },
  },
  interactions: [{ id: "reveal-1", kind: "reveal", trigger: "ui:entry", targets: ["ui:card"], freezeAt: 999 }],
  timeline: [
    { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "ui:card", at: 0, duration: 0 },
    { kind: "tween", sceneId: "s1", beatId: "b1", nodeId: "ui:card", property: "scale", keyframes: [{ at: 1000, value: 1 }, { at: 1500, value: 0.1 }] },
    { kind: "hide", sceneId: "s1", beatId: "b1", nodeId: "ui:card", at: 1500 },
    { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "ui:entry", at: 1500, duration: 0 },
  ],
  duration: 3000,
});

describe("界面交互：展开 = 把目标子树冻结在指定时刻", () => {
  it("收起后点开按冻结时刻显示", () => {
    const engine = new PlaybackEngine(playable);
    engine.seek(2000);
    expect(engine.state().effectiveOpacities.get("ui:card")).toBe(0);
    expect(engine.toggleInteraction("reveal-1")).toBe(true);
    const state = engine.state();
    expect(state.revealed).toEqual(["reveal-1"]);
    expect(state.effectiveOpacities.get("ui:card")).toBe(1);
    expect(state.effectiveOpacities.get("ui:card#t")).toBe(1);
    expect(state.animated.get("ui:card")?.scale).toBeUndefined();
    expect(state.effectiveOpacities.get("ui:entry")).toBe(1);
  });

  it("按需目标展开时可见", () => {
    const doc = JSON.parse(playable) as { timeline: Array<{ nodeId?: string }> };
    doc.timeline = [
      { kind: "hide", sceneId: "s1", beatId: "b1", nodeId: "ui:card", at: 0 },
      { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "ui:entry", at: 0, duration: 0 },
    ] as never;
    const engine = new PlaybackEngine(JSON.stringify(doc));
    engine.seek(2000);
    expect(engine.state().effectiveOpacities.get("ui:card")).toBe(0);
    engine.toggleInteraction("reveal-1");
    expect(engine.state().effectiveOpacities.get("ui:card")).toBe(1);
    expect(engine.state().effectiveOpacities.get("ui:card#t")).toBe(1);
    engine.toggleInteraction("reveal-1");
    expect(engine.state().effectiveOpacities.get("ui:card")).toBe(0);
  });

  it("seek 一律关闭，未知交互不生效", () => {
    const engine = new PlaybackEngine(playable);
    engine.seek(2000);
    engine.toggleInteraction("reveal-1");
    expect(engine.toggleInteraction("reveal-1")).toBe(false);
    engine.toggleInteraction("reveal-1");
    engine.seek(2500);
    expect(engine.state().revealed).toEqual([]);
    expect(engine.toggleInteraction("nope")).toBe(false);
  });

  it("dim 节点变淡，关闭后恢复", () => {
    const doc = JSON.parse(playable) as { interactions: Array<Record<string, unknown>>; timeline: unknown[] };
    doc.interactions[0]!.dim = { nodeIds: ["scene:s1"], opacity: 0.3 };
    doc.timeline.push({ kind: "tween", sceneId: "s1", beatId: "b1", nodeId: "scene:s1", property: "opacity", keyframes: [{ at: 2800, value: 0.1 }] });
    const engine = new PlaybackEngine(JSON.stringify(doc));
    engine.seek(2000);
    expect(engine.state().animated.get("scene:s1")?.opacity).toBeUndefined();
    engine.toggleInteraction("reveal-1");
    expect(engine.state().animated.get("scene:s1")?.opacity).toBe(0.3);
    engine.toggleInteraction("reveal-1");
    expect(engine.state().animated.get("scene:s1")?.opacity).toBeUndefined();
    engine.seek(2900);
    engine.toggleInteraction("reveal-1");
    expect(engine.state().animated.get("scene:s1")?.opacity).toBe(0.1);
  });
});
