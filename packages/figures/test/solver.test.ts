import { describe, expect, it } from "vitest";
import type { DiagramGraph, SymbolLibrary, Vec2 } from "@aniany/contracts";
import { solveGraph } from "../src/index";

const library: SymbolLibrary = {
  joint: {
    id: "joint",
    bounds: { x: -5, y: -5, width: 10, height: 10 },
    pins: { n: { x: 0, y: 0 } },
    draw: () => [],
  },
  offset: {
    id: "offset",
    bounds: { x: -5, y: -5, width: 20, height: 10 },
    pins: { n: { x: 10, y: 0 } },
    draw: () => [],
  },
};

function at(parts: Array<{ id: string; at: Vec2 }>, id: string): Vec2 {
  const p = parts.find((x) => x.id === id);
  if (!p) throw new Error(`missing ${id}`);
  return p.at;
}

function graph(parts: DiagramGraph["parts"], constraints: DiagramGraph["constraints"]): DiagramGraph {
  return { parts, constraints };
}

function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

describe("PBD 约束求解（示意级）", () => {
  it("distance：一端固定，另一端被拉到目标长度", () => {
    const g = graph(
      [
        { id: "a", ref: "joint", at: { x: 0, y: 0 } },
        { id: "b", ref: "joint", at: { x: 100, y: 0 } },
      ],
      [
        { id: "anchor-a", kind: "anchor", a: { part: "a", pin: "n" }, at: { x: 0, y: 0 } },
        { id: "ab", kind: "distance", a: { part: "a", pin: "n" }, b: { part: "b", pin: "n" }, length: 150 },
      ]
    );
    const result = solveGraph(g, library);
    expect(result.maxResidual).toBeLessThan(0.01);
    expect(at(result.parts, "a")).toEqual({ x: 0, y: 0 });
    expect(at(result.parts, "b").x).toBeCloseTo(150, 1);
    expect(at(result.parts, "b").y).toBeCloseTo(0, 1);
  });

  it("coincident：两 pin 重合", () => {
    const g = graph(
      [
        { id: "a", ref: "joint", at: { x: 0, y: 0 } },
        { id: "b", ref: "joint", at: { x: 100, y: 50 } },
      ],
      [
        { id: "anchor-a", kind: "anchor", a: { part: "a", pin: "n" }, at: { x: 0, y: 0 } },
        { id: "join", kind: "coincident", a: { part: "a", pin: "n" }, b: { part: "b", pin: "n" } },
      ]
    );
    const result = solveGraph(g, library);
    expect(distance(at(result.parts, "a"), at(result.parts, "b"))).toBeLessThan(0.01);
  });

  it("四连杆闭环：所有连杆长度收敛", () => {
    const g = graph(
      [
        { id: "a", ref: "joint", at: { x: 0, y: 0 } },
        { id: "b", ref: "joint", at: { x: 95, y: 5 } },
        { id: "c", ref: "joint", at: { x: 105, y: 75 } },
        { id: "d", ref: "joint", at: { x: 0, y: 80 } },
      ],
      [
        { id: "anchor-a", kind: "anchor", a: { part: "a", pin: "n" }, at: { x: 0, y: 0 } },
        { id: "anchor-d", kind: "anchor", a: { part: "d", pin: "n" }, at: { x: 0, y: 80 } },
        { id: "ab", kind: "distance", a: { part: "a", pin: "n" }, b: { part: "b", pin: "n" }, length: 100 },
        { id: "bc", kind: "distance", a: { part: "b", pin: "n" }, b: { part: "c", pin: "n" }, length: 80 },
        { id: "cd", kind: "distance", a: { part: "c", pin: "n" }, b: { part: "d", pin: "n" }, length: 100 },
        { id: "da", kind: "distance", a: { part: "d", pin: "n" }, b: { part: "a", pin: "n" }, length: 80 },
      ]
    );
    const result = solveGraph(g, library, { iterations: 200, tolerance: 0.01 });
    expect(result.diagnostics.some((d) => d.severity === "error")).toBe(false);
    const d = (x: string, y: string): number => distance(at(result.parts, x), at(result.parts, y));
    expect(d("a", "b")).toBeCloseTo(100, 0);
    expect(d("b", "c")).toBeCloseTo(80, 0);
    expect(d("c", "d")).toBeCloseTo(100, 0);
    expect(d("d", "a")).toBeCloseTo(80, 0);
    expect(Number.isFinite(at(result.parts, "b").x)).toBe(true);
  });

  it("确定性：同输入同输出", () => {
    const g = graph(
      [
        { id: "a", ref: "joint", at: { x: 0, y: 0 } },
        { id: "b", ref: "joint", at: { x: 90, y: 10 } },
      ],
      [
        { id: "anchor-a", kind: "anchor", a: { part: "a", pin: "n" }, at: { x: 0, y: 0 } },
        { id: "ab", kind: "distance", a: { part: "a", pin: "n" }, b: { part: "b", pin: "n" }, length: 120 },
      ]
    );
    const first = solveGraph(g, library);
    const second = solveGraph(g, library);
    expect(second.parts).toEqual(first.parts);
  });

  it("未知 pin 记 UNKNOWN_PIN", () => {
    const g = graph(
      [
        { id: "a", ref: "joint", at: { x: 0, y: 0 } },
        { id: "b", ref: "joint", at: { x: 100, y: 0 } },
      ],
      [{ id: "ab", kind: "distance", a: { part: "a", pin: "n" }, b: { part: "b", pin: "nope" }, length: 100 }]
    );
    const result = solveGraph(g, library);
    expect(result.diagnostics.some((d) => d.code === "GRAPH_UNKNOWN_PIN")).toBe(true);
  });

  it("两端固定且距离不符记超约束", () => {
    const g = graph(
      [
        { id: "a", ref: "joint", at: { x: 0, y: 0 } },
        { id: "b", ref: "joint", at: { x: 50, y: 0 } },
      ],
      [
        { id: "anchor-a", kind: "anchor", a: { part: "a", pin: "n" }, at: { x: 0, y: 0 } },
        { id: "anchor-b", kind: "anchor", a: { part: "b", pin: "n" }, at: { x: 50, y: 0 } },
        { id: "ab", kind: "distance", a: { part: "a", pin: "n" }, b: { part: "b", pin: "n" }, length: 100 },
      ]
    );
    const result = solveGraph(g, library);
    expect(result.diagnostics.some((d) => d.code === "GRAPH_OVER_CONSTRAINED" && d.severity === "error")).toBe(true);
  });

  it("旋转 pin 的复合矩阵正确", () => {
    const g = graph(
      [
        // local pin (10,0)，rotate 90° → 世界 (0,10)
        { id: "a", ref: "offset", at: { x: 0, y: 0 }, rotate: 90 },
        { id: "b", ref: "joint", at: { x: 0, y: 10 } },
      ],
      [
        { id: "anchor-b", kind: "anchor", a: { part: "b", pin: "n" }, at: { x: 0, y: 10 } },
        { id: "join", kind: "coincident", a: { part: "a", pin: "n" }, b: { part: "b", pin: "n" } },
      ]
    );
    const result = solveGraph(g, library);
    // 若 pin 世界坐标算错（比如忽略 rotate），a 会被拉走。
    expect(at(result.parts, "a").x).toBeCloseTo(0);
    expect(at(result.parts, "a").y).toBeCloseTo(0);
  });
});
