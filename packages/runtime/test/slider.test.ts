import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "../src/index";

const playable = JSON.stringify({
  schemaVersion: "playable/3",
  documentId: "slider",
  theme: { id: "classroom" },
  scene: { root: { kind: "group", children: [] } },
  timeline: [],
  duration: 2000,
  interactions: [
    {
      id: "s1",
      kind: "slider",
      schemaVersion: "slider/1",
      feature: "interaction.slider",
      payload: {
        parameter: "a",
        min: 0,
        max: 2,
        step: 0.5,
        value: 1,
        targetNodeId: "plot-1",
        track: { x: 100, y: 400, width: 300, height: 44, space: "world" },
      },
    },
  ],
});

describe("slider 运行时", () => {
  it("初值来自 payload", () => {
    const engine = new PlaybackEngine(playable);
    expect(engine.parameter("a")).toBe(1);
    expect(engine.sliderValue("s1")).toBe(1);
    expect(engine.state().parameters).toEqual({ a: 1 });
  });

  it("按步长量化并钳制", () => {
    const engine = new PlaybackEngine(playable);
    expect(engine.setParameter("a", 1.7)).toBe(1.5);
    expect(engine.setParameter("a", 9)).toBe(2);
    expect(engine.setParameter("a", -1)).toBe(0);
    expect(engine.state().parameters).toEqual({ a: 0 });
  });

  it("跳转保留参数", () => {
    const engine = new PlaybackEngine(playable);
    engine.setParameter("a", 1.5);
    engine.seek(1500);
    expect(engine.parameter("a")).toBe(1.5);
    engine.seek(0);
    expect(engine.parameter("a")).toBe(1.5);
  });

  it("未知参数返回 undefined", () => {
    const engine = new PlaybackEngine(playable);
    expect(engine.parameter("missing")).toBeUndefined();
    expect(engine.setParameter("missing", 1)).toBeUndefined();
  });
});
