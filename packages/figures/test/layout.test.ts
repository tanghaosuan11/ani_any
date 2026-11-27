import { describe, expect, it } from "vitest";
import type { FigureGraph } from "@aniany/contracts";
import { gridLayout, layoutFigure, rankLayout, type FigureLayoutStrategy } from "../src/index";

const graph = (nodes: number, edges: Array<[number, number]> = [], layoutHints?: FigureGraph["layoutHints"]): FigureGraph => ({
  schemaVersion: "figure-graph/1",
  domain: "test",
  archetype: "schematic",
  nodes: Array.from({ length: nodes }, (_, i) => ({ id: `n${i}`, kind: "node" })),
  edges: edges.map(([a, b], i) => ({ id: `e${i}`, from: { node: `n${a}` }, to: { node: `n${b}` }, kind: "flow" })),
  ...(layoutHints ? { layoutHints } : {}),
});

describe("layoutFigure（示意级）", () => {
  it("grid：确定性网格，行列/画布正确", () => {
    const g = graph(4, [], { mode: "grid", columns: 2 });
    const a = layoutFigure(g, { mode: "grid" });
    const b = layoutFigure(g, { mode: "grid" });
    expect(a).toEqual(b);
    expect(a.diagnostics).toEqual([]);
    expect(a.nodes.map((n) => n.id)).toEqual(["n0", "n1", "n2", "n3"]);
    expect(a.nodes[0]!.at).toEqual({ x: 72, y: 62 });
    expect(a.nodes[1]!.at).toEqual({ x: 200, y: 62 });
    expect(a.nodes[2]!.at).toEqual({ x: 72, y: 170 });
    expect(a.canvas).toEqual({ width: 272, height: 232 });
  });

  it("rank：DAG 分层，横向 rank 递增", () => {
    const g = graph(3, [[0, 1], [1, 2]], { mode: "rank", direction: "horizontal" });
    const result = layoutFigure(g, { mode: "rank" });
    expect(result.diagnostics).toEqual([]);
    const byId = new Map(result.nodes.map((n) => [n.id, n.at]));
    expect(byId.get("n0")!.x).toBeLessThan(byId.get("n1")!.x);
    expect(byId.get("n1")!.x).toBeLessThan(byId.get("n2")!.x);
    expect(byId.get("n0")!.y).toBeCloseTo(byId.get("n2")!.y);
  });

  it("rank 画布高度容纳整列", () => {
    // 四对独立关系：两层，每层 4 个节点竖向叠放。
    const g = graph(8, [[0, 1], [2, 3], [4, 5], [6, 7]], { mode: "rank", direction: "horizontal" });
    const result = layoutFigure(g, { mode: "rank" });
    const ys = result.nodes.map((n) => n.at.y);
    const bottom = Math.max(...ys);
    expect(result.canvas.height).toBeGreaterThan(bottom);
    // 同层节点互不重叠（纵向依次排开）。
    const rank0 = result.nodes.filter((n) => ["n0", "n2", "n4", "n6"].includes(n.id)).map((n) => n.at.y).sort((a, b) => a - b);
    for (let i = 1; i < rank0.length; i++) expect(rank0[i]!).toBeGreaterThan(rank0[i - 1]!);
  });

  it("rank：有环时回退 grid + warning", () => {
    const g = graph(2, [[0, 1], [1, 0]], { mode: "rank" });
    const result = layoutFigure(g, { mode: "rank" });
    expect(result.diagnostics.some((d) => d.code === "FIGURE_LAYOUT_CYCLE" && d.severity === "warning")).toBe(true);
    expect(result.nodes).toHaveLength(2);
  });

  it("非法图不产出节点", () => {
    const g: FigureGraph = {
      schemaVersion: "figure-graph/1",
      domain: "test",
      archetype: "schematic",
      nodes: [{ id: "a", kind: "n" }],
      edges: [{ id: "e", from: { node: "a" }, to: { node: "ghost" }, kind: "flow" }],
    };
    const result = layoutFigure(g, { mode: "grid" });
    expect(result.nodes).toEqual([]);
    expect(result.diagnostics.some((d) => d.code === "FIGURE_UNKNOWN_NODE" && d.severity === "error")).toBe(true);
  });

  it("符号尺寸由 resolver 注入", () => {
    const g: FigureGraph = {
      schemaVersion: "figure-graph/1",
      domain: "test",
      archetype: "schematic",
      nodes: [{ id: "r", kind: "component", symbol: "resistor" }],
    };
    const result = layoutFigure(g, {
      mode: "grid",
      symbols: (id) =>
        id === "resistor"
          ? { bounds: { x: -40, y: -20, width: 80, height: 40 }, pins: { a: { x: -40, y: 0 }, b: { x: 40, y: 0 } } }
          : undefined,
    });
    // cell 80x40；bounds 居中 → at 为 cell center (72, 52)
    expect(result.nodes[0]!.at).toEqual({ x: 72, y: 52 });
    expect(result.canvas).toEqual({ width: 144, height: 104 });
  });

  it("label 测量、避让并扩画布", () => {
    const g: FigureGraph = {
      schemaVersion: "figure-graph/1",
      domain: "test",
      archetype: "schematic",
      nodes: [
        { id: "a", kind: "component", symbol: "battery" },
        { id: "b", kind: "component", symbol: "resistor" },
      ],
      annotations: [
        { id: "la", target: { node: "a" }, text: "电源提供电压", placement: "above" },
        { id: "lb", target: { node: "b" }, text: "串联电流相同", placement: "below" },
      ],
    };
    const result = layoutFigure(g, {
      mode: "grid",
      symbols: (id) =>
        id === "battery"
          ? { bounds: { x: -40, y: -30, width: 80, height: 60 }, pins: {} }
          : { bounds: { x: -40, y: -20, width: 80, height: 40 }, pins: {} },
    });
    expect(result.labels).toHaveLength(2);
    expect(result.labels!.every((l) => l.at.x >= 0 && l.at.y >= 0)).toBe(true);
    const a = result.labels!.find((l) => l.id === "la")!;
    const nodeA = result.nodes.find((n) => n.id === "a")!;
    const nodeRect = { x: nodeA.at.x - 40, y: nodeA.at.y - 30, width: 80, height: 60 };
    const overlaps =
      a.at.x < nodeRect.x + nodeRect.width &&
      a.at.x + a.width > nodeRect.x &&
      a.at.y < nodeRect.y + nodeRect.height &&
      a.at.y + a.height > nodeRect.y;
    expect(overlaps).toBe(false);
    expect(result.canvas.width).toBeGreaterThanOrEqual(a.at.x + a.width);
  });

  it("label 不压在连线上", () => {
    const g: FigureGraph = {
      schemaVersion: "figure-graph/1",
      domain: "test",
      archetype: "schematic",
      nodes: [
        { id: "a", kind: "component", symbol: "resistor" },
        { id: "b", kind: "component", symbol: "resistor" },
      ],
      edges: [{ id: "e", from: { node: "a" }, to: { node: "b" }, kind: "wire" }],
      annotations: [{ id: "l", target: { node: "a" }, text: "A", placement: "right" }],
    };
    const result = layoutFigure(g, {
      strategy: {
        id: "test.flat",
        layout: (graph) => ({
          nodes: graph.nodes.map((node, index) => ({ id: node.id, at: { x: 100 + index * 200, y: 100 } })),
          canvas: { width: 400, height: 200 },
          diagnostics: [],
        }),
      },
      measureText: () => ({ width: 60, height: 30 }),
    });
    const label = result.labels![0]!;
    expect(label.at.y).toBeLessThan(70);
  });

  it("label 测量可注入", () => {
    const g: FigureGraph = {
      schemaVersion: "figure-graph/1",
      domain: "test",
      archetype: "schematic",
      nodes: [{ id: "n", kind: "component", symbol: "resistor" }],
      annotations: [{ id: "l", target: { node: "n" }, text: "x" }],
    };
    const result = layoutFigure(g, {
      mode: "grid",
      measureText: () => ({ width: 120, height: 30 }),
    });
    expect(result.labels).toEqual([{ id: "l", at: expect.any(Object), width: 120, height: 30 }]);
  });

  it("label 无处可放记 OVERLAP error", () => {
    const g: FigureGraph = {
      schemaVersion: "figure-graph/1",
      domain: "test",
      archetype: "schematic",
      nodes: [{ id: "n", kind: "component", symbol: "resistor" }],
      annotations: [
        { id: "a1", target: { node: "n" }, text: "标注一", placement: "above" },
        { id: "a2", target: { node: "n" }, text: "标注二", placement: "below" },
        { id: "a3", target: { node: "n" }, text: "标注三", placement: "left" },
      ],
    };
    const result = layoutFigure(g, {
      mode: "grid",
      labelFontSize: 18,
      measureText: () => ({ width: 120, height: 30 }),
    });
    expect(result.diagnostics.some((d) => d.code === "FIGURE_LABEL_OVERLAP" && d.severity === "error")).toBe(true);
  });

  it("dropOverlappingLabels 跳过放不下的标注", () => {
    const g: FigureGraph = {
      schemaVersion: "figure-graph/1",
      domain: "test",
      archetype: "schematic",
      nodes: [{ id: "n", kind: "component", symbol: "resistor" }],
      annotations: [
        { id: "a1", target: { node: "n" }, text: "标注一", placement: "above" },
        { id: "a2", target: { node: "n" }, text: "标注二", placement: "below" },
        { id: "a3", target: { node: "n" }, text: "标注三", placement: "left" },
      ],
    };
    const result = layoutFigure(g, {
      mode: "grid",
      labelFontSize: 18,
      measureText: () => ({ width: 120, height: 30 }),
      dropOverlappingLabels: true,
    });
    expect(result.diagnostics.some((d) => d.code === "FIGURE_LABEL_SKIPPED" && d.severity === "warning")).toBe(true);
    expect(result.diagnostics.some((d) => d.code === "FIGURE_LABEL_OVERLAP")).toBe(false);
    expect(result.labels?.length ?? 0).toBeLessThan(3);
  });

  it("领域策略可注入（不把电路逻辑写进 figures）", () => {
    const custom: FigureLayoutStrategy = {
      id: "test.custom/1",
      layout: (g) => ({
        nodes: g.nodes.map((n, i) => ({ id: n.id, at: { x: 100 + i * 10, y: 200 } })),
        canvas: { width: 400, height: 300 },
        diagnostics: [],
      }),
    };
    const result = layoutFigure(graph(2), { strategy: custom });
    expect(result.nodes[0]!.at).toEqual({ x: 100, y: 200 });
    expect(result.nodes[1]!.at).toEqual({ x: 110, y: 200 });
  });

  it("rail/free 缺策略时退回 grid", () => {
    const result = layoutFigure(graph(2), { mode: "rail" });
    expect(result.diagnostics.some((d) => d.code === "FIGURE_LAYOUT_UNSUPPORTED")).toBe(true);
    expect(result.nodes).toHaveLength(2);
  });

  it("内置策略可直接调用", () => {
    const g = graph(3, [[0, 1], [1, 2]]);
    expect(gridLayout.id).toBe("figure.layout.grid/1");
    expect(rankLayout.id).toBe("figure.layout.rank/3");
    expect(gridLayout.layout(g, {}).nodes).toHaveLength(3);
    expect(rankLayout.layout(g, {}).nodes).toHaveLength(3);
  });
});

describe("分层布局：长边通道、去环、层内排序", () => {
  const box = { bounds: { x: -50, y: -20, width: 100, height: 40 }, pins: {} };
  const sized = (g: FigureGraph): FigureGraph => ({ ...g, nodes: (g.nodes ?? []).map((n) => ({ ...n, symbol: "box" })) });
  const run = (g: FigureGraph) => layoutFigure(sized(g), { mode: "rank", symbols: () => box });
  const inside = (p: { x: number; y: number }, c: { x: number; y: number }) => Math.abs(p.x - c.x) < 50 && Math.abs(p.y - c.y) < 20;

  it("跨层边每层一进一出", () => {
    // n0 → n1 → n2，外加跨两层的 n0 → n2。
    const result = run(graph(3, [[0, 1], [1, 2], [0, 2]]));
    const at = new Map(result.nodes.map((n) => [n.id, n.at]));
    const route = result.edges?.find((e) => e.id === "e2");
    expect(route?.via).toHaveLength(2);
    expect(result.edges?.some((e) => e.id !== "e2")).toBe(false);
    const points = [at.get("n0")!, ...route!.via, at.get("n2")!];
    for (let i = 0; i + 1 < points.length; i++) {
      for (let t = 0.05; t < 0.95; t += 0.05) {
        const p = { x: points[i]!.x + (points[i + 1]!.x - points[i]!.x) * t, y: points[i]!.y + (points[i + 1]!.y - points[i]!.y) * t };
        expect(inside(p, at.get("n1")!)).toBe(false);
      }
    }
  });

  it("有环时仍按分层摆放（反转回边），不再退回网格", () => {
    const result = run(graph(3, [[0, 1], [1, 2], [2, 0]]));
    const xs = new Map(result.nodes.map((n) => [n.id, n.at.x]));
    expect(xs.get("n0")!).toBeLessThan(xs.get("n1")!);
    expect(xs.get("n1")!).toBeLessThan(xs.get("n2")!);
    // 被反转的边 n2 → n0 跨两层，途经点按原始方向（从 n2 往 n0）排列。
    const via = result.edges!.find((e) => e.id === "e2")!.via;
    expect(via[0]!.x).toBeGreaterThan(via[1]!.x);
  });

  it("层内按重心重排以减少交叉：交叉的两条边被理顺", () => {
    // 第一层 n0、n1，第二层 n2、n3；n0 → n3、n1 → n2 按声明顺序会交叉。
    const result = run(graph(4, [[0, 3], [1, 2]]));
    const y = new Map(result.nodes.map((n) => [n.id, n.at.y]));
    expect(Math.sign(y.get("n0")! - y.get("n1")!)).toBe(Math.sign(y.get("n3")! - y.get("n2")!));
  });

  it("没有长边、没有交叉的图：层内顺序保持声明顺序", () => {
    const result = run(graph(4, [[0, 2], [1, 3]]));
    const y = new Map(result.nodes.map((n) => [n.id, n.at.y]));
    expect(y.get("n0")!).toBeLessThan(y.get("n1")!);
    expect(y.get("n2")!).toBeLessThan(y.get("n3")!);
    expect(result.edges).toBeUndefined();
  });

  it("单前驱节点与前驱排成一线", () => {
    // 第一层 n0、n1、n2，第二层只有 n3，且只连 n2。
    const result = run(graph(4, [[2, 3]]));
    const y = new Map(result.nodes.map((n) => [n.id, n.at.y]));
    expect(y.get("n3")).toBe(y.get("n2"));
  });

  it("mainGap 只改层间距，不改层内间距", () => {
    const a = run(graph(3, [[0, 1], [0, 2]]));
    const b = layoutFigure(sized(graph(3, [[0, 1], [0, 2]])), { mode: "rank", symbols: () => box, mainGap: 100 });
    const at = (r: typeof a, id: string) => r.nodes.find((n) => n.id === id)!.at;
    expect(at(b, "n1").x - at(b, "n0").x).toBe(at(a, "n1").x - at(a, "n0").x + 52);
    expect(at(b, "n2").y - at(b, "n1").y).toBe(at(a, "n2").y - at(a, "n1").y);
  });
});
