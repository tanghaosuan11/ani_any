import { describe, expect, it } from "vitest";
import { DiagramGraphSchema } from "../src/index";

const graph = {
  canvas: { width: 400, height: 240 },
  parts: [
    { id: "a", ref: "joint", at: { x: 0, y: 0 } },
    { id: "b", ref: "joint", at: { x: 100, y: 0 } },
  ],
  constraints: [
    { id: "ab", kind: "distance", a: { part: "a", pin: "n" }, b: { part: "b", pin: "n" }, length: 120, render: { route: "straight" } },
    { id: "anchor-a", kind: "anchor", a: { part: "a", pin: "n" }, at: { x: 0, y: 0 } },
  ],
};

describe("DiagramGraph 合同", () => {
  it("connectors 可缺省", () => {
    const parsed = DiagramGraphSchema.parse(graph);
    expect(parsed.parts).toHaveLength(2);
    expect(parsed.constraints).toHaveLength(2);
    expect(parsed.connectors).toEqual([]);
  });

  it("拒绝未知约束 kind", () => {
    const bad = { ...graph, constraints: [{ id: "x", kind: "spring", a: { part: "a", pin: "n" } }] };
    expect(DiagramGraphSchema.safeParse(bad).success).toBe(false);
  });

  it("拒绝非正连杆长度", () => {
    const bad = {
      ...graph,
      constraints: [{ id: "ab", kind: "distance", a: { part: "a", pin: "n" }, b: { part: "b", pin: "n" }, length: 0 }],
    };
    expect(DiagramGraphSchema.safeParse(bad).success).toBe(false);
  });

  it("anchor 必须有目标坐标", () => {
    const bad = { ...graph, constraints: [{ id: "anchor-a", kind: "anchor", a: { part: "a", pin: "n" } }] };
    expect(DiagramGraphSchema.safeParse(bad).success).toBe(false);
  });
});
