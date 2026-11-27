import { describe, expect, it } from "vitest";
import { zoomView } from "../../apps/debugger/src/lib/viewport";

const baseOffset = { x: 100, y: 50 };

describe("画布缩放", () => {
  it("锚点下的内容保持不动", () => {
    const pan = { x: 10, y: -5 };
    const anchor = { x: 300, y: 200 };
    const next = zoomView({ zoom: 1, pan, baseOffset, factor: 2, anchor });
    const offsetBefore = { x: baseOffset.x + pan.x, y: baseOffset.y + pan.y };
    const offsetAfter = { x: baseOffset.x + next.pan.x, y: baseOffset.y + next.pan.y };
    expect((anchor.x - offsetAfter.x) / next.zoom).toBeCloseTo((anchor.x - offsetBefore.x) / 1);
    expect((anchor.y - offsetAfter.y) / next.zoom).toBeCloseTo((anchor.y - offsetBefore.y) / 1);
    expect(next.zoom).toBe(2);
  });

  it("没有锚点时只改 zoom", () => {
    const next = zoomView({ zoom: 1, pan: { x: 5, y: 5 }, baseOffset, factor: 1.5 });
    expect(next).toEqual({ zoom: 1.5, pan: { x: 5, y: 5 } });
  });

  it("缩放有上下限", () => {
    expect(zoomView({ zoom: 3.9, pan: { x: 0, y: 0 }, baseOffset, factor: 2 }).zoom).toBe(4);
    expect(zoomView({ zoom: 0.6, pan: { x: 0, y: 0 }, baseOffset, factor: 0.5 }).zoom).toBe(0.5);
  });
});
