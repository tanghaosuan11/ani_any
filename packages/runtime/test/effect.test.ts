import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "../src/index";

function document(interactions: unknown[]): string {
  return JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "effects",
    theme: { id: "classroom" },
    scene: {
      root: {
        kind: "group",
        children: ["tip", "bar", "curve"].map((id) => ({
          kind: "leaf",
          id,
          shape: id === "curve" ? { kind: "path", d: "M0 0 L1 1" } : { kind: "rect", size: { width: 10, height: 10 } },
          paint: [{ kind: "fill", token: "ui.paper.surface" }],
        })),
      },
    },
    timeline: [],
    duration: 3000,
    interactions,
  });
}

const reveal = {
  id: "r1",
  kind: "reveal",
  schemaVersion: "reveal/1",
  feature: "interaction.reveal",
  payload: {
    trigger: "tip",
    targets: ["bar"],
    freezeAt: 0,
    effects: [
      { when: "open", effects: [{ kind: "show", nodeIds: ["tip"] }] },
      { when: "close", effects: [{ kind: "hide", nodeIds: ["tip"] }] },
    ],
  },
};

const choice = {
  id: "c1",
  kind: "choice",
  schemaVersion: "choice/1",
  feature: "interaction.choice",
  payload: {
    options: [
      { id: "a", correct: false, hitArea: { x: 0, y: 0, width: 10, height: 10, space: "world" } },
      { id: "b", correct: true, hitArea: { x: 0, y: 20, width: 10, height: 10, space: "world" } },
    ],
    correct: ["b"],
    multiple: false,
    pauseAt: 1000,
    effects: [
      {
        when: "correct",
        effects: [
          { kind: "set", target: "k", property: "parameter", value: 2 },
          { kind: "set", target: "curve", property: "path", value: "M0 0 L5 5" },
          { kind: "tween", target: "bar", property: "opacity", to: 0, durationMs: 1000 },
        ],
      },
      { when: "wrong", effects: [{ kind: "show", nodeIds: ["tip"] }] },
    ],
  },
};

describe("交互效果", () => {
  it("展开与收起切换节点可见性", () => {
    const engine = new PlaybackEngine(document([reveal]));
    expect(engine.toggleInteraction("r1")).toBe(true);
    expect(engine.state().opacities.get("tip")).toBe(1);
    expect(engine.toggleInteraction("r1")).toBe(false);
    expect(engine.state().opacities.get("tip")).toBe(0);
  });

  it("答对执行参数 / 路径 / 补间", () => {
    const engine = new PlaybackEngine(document([choice]));
    engine.tick(2000);
    expect(engine.answerChoice("c1", ["b"])).toBe(true);
    expect(engine.state().parameters.k).toBe(2);
    expect(engine.state().animated.get("curve")?.pathD).toBe("M0 0 L5 5");
    expect(engine.state().opacities.get("bar")).toBe(1);
    engine.tick(500);
    expect(engine.state().opacities.get("bar")).toBe(0.5);
    engine.tick(500);
    expect(engine.state().opacities.get("bar")).toBe(0);
  });

  it("答错只执行错误分支", () => {
    const engine = new PlaybackEngine(document([choice]));
    engine.tick(2000);
    expect(engine.answerChoice("c1", ["a"])).toBe(false);
    expect(engine.state().opacities.get("tip")).toBe(1);
    expect(engine.state().parameters.k).toBeUndefined();
  });
});
