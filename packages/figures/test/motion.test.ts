import { describe, expect, it } from "vitest";
import { bakeMotionTracks, bakeScaleTrack, simulateIncline, simulateProjectile, simulateRolling } from "../src/index";

describe("运动学：无滑滚动", () => {
  it("x=v·t，angle=distance/r", () => {
    const samples = simulateRolling({ radius: 20, velocity: 100, duration: 1000, dt: 500 });
    expect(samples.map((s) => s.t)).toEqual([0, 500, 1000]);
    expect(samples[0]).toMatchObject({ x: 0, y: 0, angle: 0 });
    expect(samples[1]!.x).toBeCloseTo(50);
    expect(samples[2]!.x).toBeCloseTo(100);
    expect(samples[2]!.angle).toBeCloseTo((100 / 20) * (180 / Math.PI));
  });

  it("固定步长：末帧一定包含（即使不是 dt 整数倍）", () => {
    const samples = simulateRolling({ radius: 10, velocity: 10, duration: 100, dt: 30 });
    expect(samples.map((s) => s.t)).toEqual([0, 30, 60, 90, 100]);
  });

  it("向左滚：x 与角度取负", () => {
    const samples = simulateRolling({ radius: 10, velocity: 10, duration: 1000, dt: 1000, direction: -1 });
    expect(samples[1]!.x).toBeCloseTo(-10);
    expect(samples[1]!.angle).toBeCloseTo(-(10 / 10) * (180 / Math.PI));
  });
});

describe("运动学：斜面 / 抛体", () => {
  it("90° 斜面等价于自由落体（沿 y 向下）", () => {
    const samples = simulateIncline({ radius: 10, angleDeg: 90, gravity: 1000, duration: 1000, dt: 1000 });
    expect(samples[1]!.x).toBeCloseTo(0);
    expect(samples[1]!.y).toBeCloseTo(500);
  });

  it("平抛：重力 0 时 y 不变", () => {
    const samples = simulateProjectile({ velocity: 100, angleDeg: 0, gravity: 0, duration: 1000, dt: 1000 });
    expect(samples[1]!.x).toBeCloseTo(100);
    expect(samples[1]!.y).toBeCloseTo(0);
  });
});

describe("烘焙成 SceneAnimation 轨道", () => {
  it("translate 相对首帧，rotate 绝对", () => {
    const samples = simulateRolling({ radius: 20, velocity: 100, duration: 1000, dt: 500, start: { x: 40, y: 10 } });
    const tracks = bakeMotionTracks({ nodeId: "n1#wheel", samples, pivot: { x: 0, y: 0 } });
    expect(tracks).toHaveLength(2);
    const translate = tracks.find((t) => t.property === "translate")!;
    expect(translate.keyframes[0]!.value).toEqual({ x: 0, y: 0 });
    expect(translate.keyframes[2]!.value).toEqual({ x: 100, y: 0 });
    const rotate = tracks.find((t) => t.property === "rotate")!;
    expect(rotate.pivot).toEqual({ x: 0, y: 0 });
    expect(rotate.keyframes[2]!.value).toBeCloseTo((100 / 20) * (180 / Math.PI));
  });

  it("bakeScaleTrack 用目标关键帧", () => {
    const track = bakeScaleTrack("n1#f1", 0, 1.5, 100, 400);
    expect(track.property).toBe("scale");
    expect(track.keyframes).toEqual([
      { at: 100, value: 0 },
      { at: 500, value: 1.5, easing: "easeInOut" },
    ]);
  });
});
