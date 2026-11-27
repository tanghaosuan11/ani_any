import { describe, expect, it } from "vitest";
import { routePathAvoiding, routeThrough, type RouteRect } from "../src/index";

describe("直线避障（弧线兜底）", () => {
  const from = { x: 0, y: 0 };
  const to = { x: 300, y: 0 };
  const own: RouteRect[] = [
    { x: -100, y: -20, width: 100, height: 40 },
    { x: 300, y: -20, width: 100, height: 40 },
  ];

  it("不压框时仍是直线（两端所在的框不算障碍）", () => {
    const routed = routePathAvoiding(from, to, "straight", own);
    expect(routed.d).toBe("M0 0 L300 0");
    expect(routed.detoured).toBeUndefined();
  });

  it("压住中间框时改走弧线", () => {
    const middle: RouteRect = { x: 120, y: -20, width: 60, height: 40 };
    const a = routePathAvoiding(from, to, "straight", [...own, middle], 0);
    const b = routePathAvoiding(from, to, "straight", [...own, middle], 1);
    expect(a.d).toMatch(/^M0 0 Q/);
    expect(a.detoured).toBe(true);
    const cy = (d: string) => Number(/Q[-\d.]+ ([-\d.]+)/.exec(d)![1]);
    // 弧顶（t=0.5）= 控制点 y 的一半，要在框外。
    expect(Math.abs(cy(a.d) / 2)).toBeGreaterThan(20);
    expect(Math.sign(cy(a.d))).toBe(-Math.sign(cy(b.d)));
  });
});

describe("经过途经点的连线", () => {
  it("平滑曲线用三次贝塞尔", () => {
    const routed = routeThrough({ x: 0, y: 0 }, [{ x: 100, y: 50 }, { x: 200, y: 50 }], { x: 300, y: 0 });
    expect(routed.d).toBe("M0 0 C50 0 50 50 100 50 L200 50 C250 50 250 0 300 0");
    expect(routed.end).toEqual({ x: 250, y: 0 });
  });

  it("orthogonal 时画折线", () => {
    expect(routeThrough({ x: 0, y: 0 }, [{ x: 0, y: 50 }], { x: 100, y: 50 }, "orthogonal").d).toBe("M0 0 L0 50 L100 50");
  });
});

describe("curve：两端沿引脚法线进出", () => {
  it("给了出线方向时沿方向进出", () => {
    const routed = routeThrough({ x: 0, y: 0 }, [], { x: 100, y: 80 }, "curve", { start: { x: 1, y: 0 }, end: { x: -1, y: 0 } });
    // 竖向偏移比横向大，但两端仍水平进出（不会贴着框边竖着出去）。
    expect(routed.d).toBe("M0 0 C50 0 50 80 100 80");
    expect(routed.end).toEqual({ x: 50, y: 80 });
  });
});
