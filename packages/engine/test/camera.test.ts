import { describe, expect, it } from "vitest";
import { computeCamera, fitCanvas } from "../src/index";

describe("computeCamera（按幕取景，正交）", () => {
  it("画布等于视口时不输出相机", () => {
    const r = computeCamera({
      scenes: [
        { canvas: { width: 800, height: 600 }, start: 0, end: 1000 },
        { canvas: { width: 800, height: 600 }, start: 1000, end: 2000 },
      ],
      viewport: { width: 800, height: 600 },
    });
    expect(r).toBeUndefined();
  });

  it("大画布幕 → 整画布居中取景，并按场景边界 cut", () => {
    const r = computeCamera({
      scenes: [
        { canvas: { width: 800, height: 600 }, start: 0, end: 1000 },
        { canvas: { width: 1600, height: 600 }, start: 1000, end: 2000 },
      ],
      viewport: { width: 800, height: 600 },
    })!;
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ at: 0, cx: 400, cy: 300, zoom: 1 });
    expect(r[0]!.cut).toBeUndefined();
    expect(r[1]).toMatchObject({ at: 1000, cx: 800, cy: 300, zoom: 0.5, cut: true });
  });

  it("小画布只居中，大画布缩小", () => {
    expect(fitCanvas({ width: 400, height: 300 }, { width: 800, height: 600 })).toEqual({ cx: 200, cy: 150, zoom: 1 });
    expect(fitCanvas({ width: 1600, height: 600 }, { width: 800, height: 600 }).zoom).toBeCloseTo(0.5);
  });

  it("画布不大于视口时不取景", () => {
    const r = computeCamera({
      scenes: [
        {
          canvas: { width: 800, height: 600 },
          start: 0,
          end: 2000,
          spread: true,
          beats: [
            { at: 0, focus: { x: 0, y: 0, width: 790, height: 200 } },
            { at: 1000, focus: { x: 0, y: 300, width: 790, height: 200 } },
          ],
        },
      ],
      viewport: { width: 800, height: 600 },
    });
    expect(r).toBeUndefined();
  });

  it("beat 在视野内时相机不动", () => {
    const r = computeCamera({
      scenes: [
        {
          canvas: { width: 1600, height: 600 },
          start: 0,
          end: 3000,
          spread: true,
          beats: [
            { at: 0, focus: { x: 0, y: 200, width: 200, height: 200 } },
            { at: 1000, focus: { x: 300, y: 200, width: 200, height: 200 } },
            { at: 2000, focus: { x: 1400, y: 200, width: 200, height: 200 } },
          ],
        },
      ],
      viewport: { width: 800, height: 600 },
    })!;
    expect(r.map((f) => f.zoom)).toEqual([1, 1, 1]);
    // 第二个 beat 已在视野（0..800）内：不动。
    expect(r[1]).toMatchObject({ cx: 400, cy: 300 });
    // 第三个 beat 在视野外：平移过去（中心 clamp 在画布右边界内）。
    expect(r[2]).toMatchObject({ cx: 1200, cy: 300 });
  });

  it("beat 超出视口时才缩小", () => {
    const r = computeCamera({
      scenes: [
        {
          canvas: { width: 3200, height: 600 },
          start: 0,
          end: 1000,
          spread: true,
          beats: [{ at: 0, focus: { x: 0, y: 0, width: 1600, height: 400 } }],
        },
      ],
      viewport: { width: 800, height: 600 },
    })!;
    expect(r[0]!.zoom).toBeCloseTo(0.45);
  });

  it("flow 幕平移不放大，clamp 画布", () => {
    const r = computeCamera({
      scenes: [
        {
          canvas: { width: 1600, height: 600 },
          start: 0,
          end: 2000,
          spread: true,
          beats: [
            { at: 0, focus: { x: 0, y: 200, width: 200, height: 200 } },
            { at: 1000, focus: { x: 1400, y: 200, width: 200, height: 200 } },
          ],
        },
      ],
      viewport: { width: 800, height: 600 },
    })!;
    expect(r).toHaveLength(2);
    // beat1：单节点，rawZoom>1 → clamp 到 1（不放大），中心 clamp 到画布左边界。
    expect(r[0]).toMatchObject({ at: 0, zoom: 1, cx: 400, cy: 300 });
    // beat2：在视野外 → 平移过去，缩放保持 1，中心 clamp 到画布右边界内。
    expect(r[1]).toMatchObject({ at: 1000, zoom: 1, cx: 1200, cy: 300 });
  });
});
