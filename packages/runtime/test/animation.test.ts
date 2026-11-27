import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "../src/index";

function playableWithTweens(timeline: unknown[]): string {
  return JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "doc-anim",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [] } },
    timeline,
    duration: 1000,
  });
}

const base = { sceneId: "s1", beatId: "b1", nodeId: "n1" };

describe("PlaybackEngine 补帧：tween 采样", () => {
  it("五种属性在关键帧间线性插值", () => {
    const engine = new PlaybackEngine(
      playableWithTweens([
        { kind: "tween", ...base, property: "translate", keyframes: [{ at: 100, value: { x: 0, y: 0 } }, { at: 300, value: { x: 100, y: 50 } }] },
        { kind: "tween", ...base, property: "rotate", keyframes: [{ at: 100, value: 0 }, { at: 300, value: 90 }] },
        { kind: "tween", ...base, property: "scale", keyframes: [{ at: 100, value: 1 }, { at: 300, value: 2 }] },
        { kind: "tween", ...base, property: "opacity", keyframes: [{ at: 100, value: 1 }, { at: 300, value: 0.5 }] },
        { kind: "tween", ...base, property: "dashOffset", keyframes: [{ at: 100, value: 0 }, { at: 300, value: 30 }] },
      ])
    );
    engine.seek(200);
    const anim = engine.state().animated.get("n1")!;
    expect(anim.translate).toEqual({ x: 50, y: 25 });
    expect(anim.rotate).toBeCloseTo(45);
    expect(anim.scale).toBeCloseTo(1.5);
    expect(anim.opacity).toBeCloseTo(0.75);
    expect(anim.dashOffset).toBeCloseTo(15);
  });

  it("关键帧前不产生动画；末帧后保持末值", () => {
    const engine = new PlaybackEngine(
      playableWithTweens([
        { kind: "tween", ...base, property: "scale", keyframes: [{ at: 200, value: 1 }, { at: 400, value: 2 }] },
      ])
    );
    engine.seek(100);
    expect(engine.state().animated.has("n1")).toBe(false);
    engine.seek(500);
    expect(engine.state().animated.get("n1")!.scale).toBe(2);
  });

  it("easeInOut 使用平滑插值", () => {
    const engine = new PlaybackEngine(
      playableWithTweens([
        {
          kind: "tween",
          ...base,
          property: "opacity",
          keyframes: [
            { at: 0, value: 0 },
            { at: 100, value: 1, easing: "easeInOut" },
          ],
        },
      ])
    );
    engine.seek(25);
    // smoothstep(0.25) = 0.15625
    expect(engine.state().animated.get("n1")!.opacity).toBeCloseTo(0.15625);
  });

  it("morph 按时间取当前烘焙帧", () => {
    const engine = new PlaybackEngine(
      playableWithTweens([
        { kind: "morph", ...base, keyframes: [{ at: 0, d: "M0 0" }, { at: 100, d: "M10 10" }] },
      ])
    );
    engine.seek(50);
    expect(engine.state().animated.get("n1")!.pathD).toBe("M0 0");
    engine.seek(100);
    expect(engine.state().animated.get("n1")!.pathD).toBe("M10 10");
  });
});
