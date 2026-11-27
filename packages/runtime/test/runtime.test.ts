import { describe, expect, it } from "vitest";
import { decodePlayable, PlaybackEngine } from "../src/index";

const playable = JSON.stringify({
  schemaVersion: "playable/2",
  documentId: "doc-1",
  theme: { id: "classroom" },
  scene: {
    root: {
      kind: "group",
      children: [
        { kind: "leaf", id: "scene-1:n-1", shape: { kind: "text", runs: [{ text: "你好" }] }, paint: [] },
      ],
    },
  },
  timeline: [
    { kind: "show", sceneId: "scene-1", beatId: "b-1", nodeId: "scene-1:n-1", at: 0, duration: 200 },
    { kind: "narration", sceneId: "scene-1", beatId: "b-1", sentenceIndex: 0, at: 0, duration: 500, text: "你好" },
  ],
  duration: 500,
});

describe("decodePlayable", () => {
  it("解析合法 playable", () => {
    expect(decodePlayable(playable).documentId).toBe("doc-1");
  });

  it("非法 JSON 抛错", () => {
    expect(() => decodePlayable("not-json")).toThrow();
  });

  it("schemaVersion 不对抛错", () => {
    const bad = JSON.parse(playable);
    bad.schemaVersion = "playable/0";
    expect(() => decodePlayable(JSON.stringify(bad))).toThrow();
  });
});

describe("PlaybackEngine", () => {
  it("t=0 可见节点 + 旁白", () => {
    const engine = new PlaybackEngine(playable);
    engine.seek(0);
    const state = engine.state();
    expect(state.visibleNodeIds).toContain("scene-1:n-1");
    expect(state.narration).toBe("你好");
  });

  it("seek 越界被 clamp", () => {
    const engine = new PlaybackEngine(playable);
    engine.seek(9999);
    expect(engine.state().time).toBe(500);
  });

  it("subtitle=false 时不显示字幕", () => {
    const hidden = JSON.parse(playable);
    hidden.timeline[1].subtitle = false;
    const engine = new PlaybackEngine(JSON.stringify(hidden));
    engine.seek(0);
    expect(engine.state().narration).toBeUndefined();
  });

  it("旁白结束后 narration 为空", () => {
    const engine = new PlaybackEngine(playable);
    engine.seek(500);
    expect(engine.state().narration).toBeUndefined();
  });

  it("move 期间给出移动节点与进度", () => {
    const moving = JSON.stringify({
      schemaVersion: "playable/2",
      documentId: "doc",
      theme: { id: "classroom" },
      scene: { root: { kind: "group", children: [] } },
      timeline: [
        { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "n1", at: 0, duration: 1000 },
        { kind: "move", sceneId: "s1", beatId: "b1", nodeId: "n1", to: { x: 100, y: 50 }, at: 100, duration: 400 },
      ],
      duration: 500,
    });
    const engine = new PlaybackEngine(moving);
    engine.seek(300); // move 中点，progress = 0.5
    expect(engine.state().movingNodes).toEqual([{ nodeId: "n1", to: { x: 100, y: 50 }, progress: 0.5 }]);
  });
});

describe("入场淡入缓动", () => {
  it("show fade 用 easeOut", () => {
    const p = JSON.stringify({
      schemaVersion: "playable/2",
      documentId: "d",
      theme: { id: "classroom" },
      scene: { root: { kind: "group", children: [] } },
      timeline: [{ kind: "show", sceneId: "s", beatId: "b", nodeId: "n", at: 0, duration: 0, fade: 100 }],
      duration: 100,
    });
    const engine = new PlaybackEngine(p);
    engine.seek(50);
    expect(engine.state().opacities.get("n")).toBeCloseTo(0.875);
  });
});
