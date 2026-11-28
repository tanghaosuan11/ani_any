import { describe, expect, it } from "vitest";
import type { Scene } from "@aniany/contracts";
import { makeFontMeasurer, naiveMeasurer, type Measurer } from "../src/measure";
import { layoutScene, layoutStrategies, type LayoutStrategy } from "../src/layout";

function sceneWith(text: string, align?: string): Scene {
  return {
    id: "s1",
    layout: { template: "stack", ...(align ? { align } : {}) },
    nodes: [{ id: "n1", componentType: "text", props: { text } }],
    beats: [],
  };
}

describe("font-metrics 测量", () => {
  it("CJK 文本按全角计宽，长文本更宽", () => {
    const m = makeFontMeasurer({ fontSize: 24 });
    const short = m.measure(sceneWith("方程").nodes[0]!);
    const long = m.measure(sceneWith("这是一个很长的方程描述文本".repeat(2)).nodes[0]!);
    expect(long.width).toBeGreaterThan(short.width);
  });

  it("多行文本高度随行数增长", () => {
    const m = makeFontMeasurer({ fontSize: 24 });
    const single = m.measure(sceneWith("a").nodes[0]!);
    const multi = m.measure(sceneWith("a\nb\nc").nodes[0]!);
    expect(multi.height).toBeGreaterThan(single.height);
  });
});

describe("layout 越界与对齐", () => {
  it("越界节点产生 COMPILE_LAYOUT 诊断", () => {
    const scene = sceneWith("x".repeat(200));
    const result = layoutScene(scene, naiveMeasurer, { canvasWidth: 200, canvasHeight: 100 });
    expect(result.diagnostics.some((d) => d.code === "COMPILE_LAYOUT")).toBe(true);
  });

  it("fill 内容过大时缩小到放得下", () => {
    const fixed: Measurer = { profile: "fixed", measure: () => ({ width: 300, height: 150 }) };
    const scene: Scene = {
      id: "s1",
      layout: { template: "stack", contentFit: "fill" },
      nodes: [{ id: "n1", componentType: "text", props: { text: "x" } }],
      beats: [],
    };
    const result = layoutScene(scene, fixed, { canvasWidth: 200, canvasHeight: 100, padding: 0 });
    const node = result.nodes[0]!;
    expect(node.scale).toBeLessThan(1);
    expect(node.width).toBeLessThanOrEqual(200);
    expect(node.height).toBeLessThanOrEqual(100);
    expect(result.diagnostics).toEqual([]);
  });

  it("左对齐/右对齐改变 x 坐标", () => {
    const left = layoutScene(sceneWith("方程", "left"), naiveMeasurer, { canvasWidth: 800 });
    const right = layoutScene(sceneWith("方程", "right"), naiveMeasurer, { canvasWidth: 800 });
    expect(left.nodes[0]!.x).toBeLessThan(right.nodes[0]!.x);
  });
});

describe("layout 2D 模板（center/flow/grid）", () => {
  function sceneOf(template: string, n: number, extra: Record<string, unknown> = {}): Scene {
    return {
      id: "s1",
      layout: { template, ...extra },
      nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, componentType: "text", props: { text: "甲" } })),
      beats: [],
    };
  }

  it("stack 缺省视作 center（零回归）", () => {
    const a = layoutScene(sceneOf("stack", 3), naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    const b = layoutScene(sceneOf("center", 3), naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    expect(a.nodes).toEqual(b.nodes);
  });

  it("flow：节点横向排列，x 单调递增", () => {
    const r = layoutScene(sceneOf("flow", 3), naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    expect(r.nodes[0]!.x).toBeLessThan(r.nodes[1]!.x);
    expect(r.nodes[1]!.x).toBeLessThan(r.nodes[2]!.x);
    expect(r.nodes[0]!.y).toBe(r.nodes[1]!.y);
  });

  it("grid：4 节点排成 2×2", () => {
    const r = layoutScene(sceneOf("grid", 4), naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    expect(r.nodes[0]!.x).toBe(r.nodes[2]!.x); // 同列
    expect(r.nodes[0]!.y).toBe(r.nodes[1]!.y); // 同行
    expect(r.nodes[1]!.x).toBeGreaterThan(r.nodes[0]!.x);
    expect(r.nodes[2]!.y).toBeGreaterThan(r.nodes[0]!.y);
  });

  it("compare：前半在左栏、后半在右栏，同栏同 x", () => {
    const r = layoutScene(sceneOf("compare", 4), naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    expect(r.nodes[0]!.x).toBe(r.nodes[1]!.x);
    expect(r.nodes[2]!.x).toBe(r.nodes[3]!.x);
    expect(r.nodes[2]!.x).toBeGreaterThan(r.nodes[0]!.x);
  });

  it("table：按 columns 排成等宽表格", () => {
    const r = layoutScene(sceneOf("table", 4, { columns: 2 }), naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    expect(r.nodes[0]!.y).toBe(r.nodes[1]!.y);
    expect(r.nodes[0]!.x).toBe(r.nodes[2]!.x);
    expect(r.nodes[1]!.x).toBeGreaterThan(r.nodes[0]!.x);
  });

  it("timeline：左右交替，y 递增", () => {
    const r = layoutScene(sceneOf("timeline", 4), naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    expect(r.nodes[0]!.x).toBe(r.nodes[2]!.x);
    expect(r.nodes[1]!.x).toBe(r.nodes[3]!.x);
    expect(r.nodes[1]!.x).toBeGreaterThan(r.nodes[0]!.x);
    expect(r.nodes[1]!.y).toBeGreaterThan(r.nodes[0]!.y);
  });

  it("per-scene canvas 覆盖全局", () => {
    const wide = layoutScene(sceneOf("center", 1, { canvas: { width: 1600, height: 600 } }), naiveMeasurer, {
      canvasWidth: 800,
      canvasHeight: 600,
    });
    expect(wide.nodes[0]!.x).toBeGreaterThan(400);
  });

  it("flow 放不下就翻页，画布等于视口", () => {
    const tall: Scene = {
      id: "s1",
      layout: { template: "flow", widthBudget: "viewport" },
      nodes: Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, componentType: "text", props: { text: "很".repeat(60) } })),
      beats: [],
    };
    const opts = { canvasWidth: 800, canvasHeight: 600, viewport: { width: 800, height: 600 }, safeArea: true };
    const r = layoutScene(tall, naiveMeasurer, opts);
    expect(r.canvas).toEqual({ width: 800, height: 600 });
    expect(r.pageStarts.length).toBeGreaterThan(0);
    // 每个节点都落在安全区内（不越界、不压字幕带）。
    for (const n of r.nodes) {
      expect(n.y + n.height).toBeLessThanOrEqual(600 - 84);
      expect(n.x + n.width).toBeLessThanOrEqual(800);
    }
    // 新一页的首个节点回到区域顶部。
    const first = r.nodes.find((n) => n.id === r.pageStarts[0])!;
    expect(first.y).toBe(r.nodes[0]!.y);
    expect(r.diagnostics).toEqual([]);
  });

  it("flow 原地替换时逐节点居中", () => {
    const scene: Scene = {
      id: "s1",
      layout: { template: "flow", arrange: "column", replace: true },
      nodes: [
        { id: "n0", beatId: "b0", componentType: "text", props: { text: "甲" } },
        { id: "n1", beatId: "b1", componentType: "text", props: { text: "乙" } },
      ],
      beats: [],
    };
    const result = layoutScene(scene, naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    expect(result.accumulate).toBe(false);
    for (const node of result.nodes) {
      expect(node.x + node.width / 2).toBeCloseTo(400, 0);
      expect(node.y + node.height / 2).toBeCloseTo(300, 0);
    }
  });

  it("flow+column 一行一条，单页垂直居中", () => {
    const column = layoutScene(sceneOf("flow", 3, { arrange: "column" }), naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    expect(new Set(column.nodes.map((n) => n.x)).size).toBe(1);
    expect(column.nodes[0]!.y).toBeLessThan(column.nodes[1]!.y);
    expect(column.nodes[1]!.y).toBeLessThan(column.nodes[2]!.y);
    const last = column.nodes[2]!;
    expect((column.nodes[0]!.y + last.y + last.height) / 2).toBeCloseTo(300, 0);
    const inline = layoutScene(sceneOf("flow", 3), naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    expect(new Set(inline.nodes.map((n) => n.y)).size).toBe(1);
  });

  it("翻页只看 overflow，不看画布", () => {
    const tall: Scene = {
      id: "s1",
      layout: { template: "flow", canvas: { width: 800, height: 600 } },
      nodes: Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, componentType: "text", props: { text: "很".repeat(60) } })),
      beats: [],
    };
    const r = layoutScene(tall, naiveMeasurer, { canvasWidth: 800, canvasHeight: 600, viewport: { width: 800, height: 600 }, safeArea: true });
    expect(r.pageStarts.length).toBeGreaterThan(0);
    expect(r.canvas).toEqual({ width: 800, height: 600 });
  });

  it("overflow=pan 时画布宽于视口", () => {
    const r = layoutScene(sceneOf("flow", 20, { widthBudget: "wide", overflow: "pan" }), naiveMeasurer, {
      canvasWidth: 800,
      canvasHeight: 600,
      viewport: { width: 800, height: 600 },
    });
    expect(r.canvas.width).toBeGreaterThan(800);
  });

  it("flow + 显式 canvas 覆盖自动推导", () => {
    const r = layoutScene(sceneOf("flow", 3, { canvas: { width: 2000, height: 600 } }), naiveMeasurer, {
      canvasWidth: 800,
      canvasHeight: 600,
      viewport: { width: 800, height: 600 },
    });
    expect(r.canvas).toEqual({ width: 2000, height: 600 });
  });
});

describe("layout 安全区（center 避开字幕带）", () => {
  it("safeArea 让 center 避开字幕带", () => {
    const scene: Scene = {
      id: "s1",
      layout: { template: "center" },
      nodes: [{ id: "n1", componentType: "text", props: { text: "甲" } }],
      beats: [],
    };
    const plain = layoutScene(scene, naiveMeasurer, { canvasWidth: 800, canvasHeight: 600 });
    const safe = layoutScene(scene, naiveMeasurer, { canvasWidth: 800, canvasHeight: 600, safeArea: true });
    expect(safe.nodes[0]!.y).toBeLessThan(plain.nodes[0]!.y);
    // top=36, bottom=84 → regionH=480，文本高 30 → y = 36 + 225 = 261
    expect(safe.nodes[0]!.y).toBe(261);
  });
});

describe("layout 按画布比例放大内容", () => {
  const twoNodes = (template: string): Scene => ({
    id: "s1",
    layout: { template },
    nodes: [
      { id: "a", componentType: "text", props: { text: "2x = 4" } },
      { id: "b", componentType: "text", props: { text: "x = 2" } },
    ],
    beats: [],
  });

  it("1080p 画布按内容比例放大 1.8 × 0.8", () => {
    const r = layoutScene(twoNodes("center"), naiveMeasurer, { canvasWidth: 1920, canvasHeight: 1080, safeArea: true });
    for (const n of r.nodes) expect(n.scale).toBeCloseTo(1.44);
    expect(r.diagnostics).toEqual([]);
  });

  it("放大只看视口比例，不看画布", () => {
    const big: Scene = { ...twoNodes("center"), layout: { template: "center", canvas: { width: 3840, height: 2160 } } };
    const r = layoutScene(big, naiveMeasurer, { canvasWidth: 1920, canvasHeight: 1080, viewport: { width: 1920, height: 1080 }, safeArea: true });
    for (const n of r.nodes) expect(n.scale).toBeCloseTo(1.44);
  });

  it("基准画布与更小的画布不放大（示意图小画布交给相机）", () => {
    const base = layoutScene(twoNodes("center"), naiveMeasurer, { canvasWidth: 800, canvasHeight: 600, safeArea: true });
    const small = layoutScene(twoNodes("center"), naiveMeasurer, { canvasWidth: 560, canvasHeight: 360, safeArea: true });
    for (const n of [...base.nodes, ...small.nodes]) expect(n.scale).toBeUndefined();
  });

  it("flow 按视口比例放大节点", () => {
    const r = layoutScene(twoNodes("flow"), naiveMeasurer, {
      canvasWidth: 1920,
      canvasHeight: 1080,
      viewport: { width: 1920, height: 1080 },
    });
    for (const n of r.nodes) expect(n.scale).toBeCloseTo(1.44);
    const [a, b] = r.nodes;
    expect(b!.x).toBeGreaterThanOrEqual(a!.x + a!.width);
    expect(r.diagnostics).toEqual([]);
  });

  it("小画布按视口布局，由布局放大", () => {
    const r = layoutScene(twoNodes("center"), naiveMeasurer, {
      canvasWidth: 560,
      canvasHeight: 360,
      viewport: { width: 1920, height: 1080 },
      safeArea: true,
    });
    expect(r.canvas).toEqual({ width: 1920, height: 1080 });
    for (const n of r.nodes) expect(n.scale).toBeCloseTo(1.44);
  });

  it("fill 放大单个内容，默认不放宽", () => {
    const one = (contentFit?: "fill" | "natural"): Scene => ({
      id: "s1",
      layout: { template: "center", ...(contentFit ? { contentFit } : {}) },
      nodes: [{ id: "fig", componentType: "diagram", props: { text: "示意图占位" } }],
      beats: [],
    });
    const opts = { canvasWidth: 1920, canvasHeight: 1080, viewport: { width: 1920, height: 1080 }, safeArea: true };
    const natural = layoutScene(one(), naiveMeasurer, opts).nodes[0]!;
    const filled = layoutScene(one("fill"), naiveMeasurer, opts).nodes[0]!;
    expect(natural.scale).toBeCloseTo(1.44);
    expect(filled.scale!).toBeGreaterThan(1.44);
    expect(filled.x + filled.width).toBeLessThanOrEqual(1920);
  });

  it("示意图 fill 放大到内容区边界", () => {
    const fixed: Measurer = { profile: "fixed", measure: () => ({ width: 400, height: 300 }) };
    const scene: Scene = {
      id: "s1",
      layout: { template: "center", contentFit: "fill" },
      nodes: [{ id: "fig", componentType: "diagram", props: {} }],
      beats: [],
    };
    const opts = { canvasWidth: 1920, canvasHeight: 1080, viewport: { width: 1920, height: 1080 }, safeArea: true };
    const node = layoutScene(scene, fixed, opts).nodes[0]!;
    expect(node.scale!).toBeGreaterThan(2.4);
    expect(node.x + node.width).toBeLessThanOrEqual(1920);
    expect(node.y + node.height).toBeLessThanOrEqual(1080);
  });

  it("文字 fill 仍受倍率上限", () => {
    const fixed: Measurer = { profile: "fixed", measure: () => ({ width: 400, height: 300 }) };
    const scene: Scene = {
      id: "s1",
      layout: { template: "center", contentFit: "fill" },
      nodes: [{ id: "body", componentType: "text", props: { text: "x" } }],
      beats: [],
    };
    const opts = { canvasWidth: 1920, canvasHeight: 1080, viewport: { width: 1920, height: 1080 }, safeArea: true };
    expect(layoutScene(scene, fixed, opts).nodes[0]!.scale).toBeLessThan(3);
  });

  it("放大后放不下时退到能放下的比例", () => {
    const wide: Scene = {
      id: "s1",
      layout: { template: "center" },
      nodes: [{ id: "a", componentType: "text", props: { text: "很".repeat(100) } }],
      beats: [],
    };
    const r = layoutScene(wide, naiveMeasurer, { canvasWidth: 1920, canvasHeight: 1080, safeArea: true });
    const n = r.nodes[0]!;
    expect(n.scale ?? 1).toBeLessThan(1.8);
    expect(n.x + n.width).toBeLessThanOrEqual(1920);
  });
});

describe("layout 讲解模板（title / content 分区）", () => {
  it("title 在标题带，fill 放大", () => {
    const scene: Scene = {
      id: "s1",
      layout: { template: "lecture", contentFit: "fill" },
      nodes: [
        { id: "title", componentType: "text", props: { text: "移项" }, layoutIntent: { region: "title" } },
        { id: "body", componentType: "text", props: { text: "2x = 4" } },
      ],
      beats: [],
    };
    const r = layoutScene(scene, naiveMeasurer, { canvasWidth: 800, canvasHeight: 600, safeArea: true });
    const title = r.nodes.find((n) => n.id === "title")!;
    const body = r.nodes.find((n) => n.id === "body")!;
    // 标题带：top = 36（安全区上边）。
    expect(title.y).toBe(36);
    // 单内容节点放大到上限：讲解内容比例 0.8 × 填满上限 1.8 = 1.44（自然 84×30 → 121×43），居中于内容带。
    expect(body.scale).toBeCloseTo(1.44);
    expect(body.width).toBe(121);
    expect(body.height).toBe(43);
    expect(body.y).toBeGreaterThan(title.y);
    // 标题带节点作为常驻信号交给 timeline。
    expect(r.pinned).toEqual(["title"]);
  });

  it("未声明 fill 时不额外放大", () => {
    const scene: Scene = {
      id: "s1",
      layout: { template: "lecture" },
      nodes: [{ id: "body", componentType: "text", props: { text: "2x = 4" } }],
      beats: [],
    };
    const r = layoutScene(scene, naiveMeasurer, { canvasWidth: 800, canvasHeight: 600, safeArea: true });
    expect(r.nodes[0]!.scale).toBeUndefined();
  });

  it("多个 content 节点不缩放", () => {
    const scene: Scene = {
      id: "s1",
      layout: { template: "lecture" },
      nodes: [
        { id: "a", componentType: "text", props: { text: "甲" } },
        { id: "b", componentType: "text", props: { text: "乙" } },
      ],
      beats: [],
    };
    const r = layoutScene(scene, naiveMeasurer, { canvasWidth: 800, canvasHeight: 600, safeArea: true });
    for (const n of r.nodes) expect(n.scale).toBeUndefined();
  });
});

describe("layout 推导板书（derivation）", () => {
  // 测试用测量器：按 props 直接给尺寸与等号锚点，模拟公式组件的 measure。
  const measurer: Measurer = {
    profile: "test",
    measure(node) {
      const p = node.props as { w: number; h: number; alignX?: number };
      return { width: p.w, height: p.h, ...(p.alignX !== undefined ? { alignX: p.alignX } : {}) };
    },
  };
  const derivation = (nodes: Scene["nodes"]): Scene => ({ id: "s1", layout: { template: "derivation" }, nodes, beats: [] });

  it("等号列固定在 50%，长行单独缩小", () => {
    const short = derivation([{ id: "a", componentType: "equation", props: { w: 120, h: 30, alignX: 70 } }]);
    const withLong = derivation([
      { id: "a", componentType: "equation", props: { w: 120, h: 30, alignX: 70 } },
      { id: "long", componentType: "equation", props: { w: 1600, h: 30, alignX: 60 } },
    ]);
    const opts = { canvasWidth: 1920, canvasHeight: 1080, safeArea: true };
    const a1 = layoutScene(short, measurer, opts).nodes.find((n) => n.id === "a")!;
    const r = layoutScene(withLong, measurer, opts);
    const a2 = r.nodes.find((n) => n.id === "a")!;
    const long = r.nodes.find((n) => n.id === "long")!;
    const inset = Math.round(1920 * 0.06);
    const column = inset + (1920 - 2 * inset) * 0.5;
    expect(Math.abs(a1.x + 70 * a1.scale! - column)).toBeLessThanOrEqual(1);
    // 同一位置、同一比例：另一幕有长行也不影响这一行。
    expect([a2.x, a2.scale]).toEqual([a1.x, a1.scale]);
    // 长行单独缩小到放得下，等号仍在列上，右端不越界。
    expect(long.scale!).toBeLessThan(a2.scale!);
    expect(Math.abs(long.x + 60 * long.scale! - column)).toBeLessThanOrEqual(1);
    expect(long.x + long.width).toBeLessThanOrEqual(1920 - inset + 1);
  });

  it("带锚点的行按等号对齐", () => {
    const scene = derivation([
      { id: "title", componentType: "text", props: { w: 100, h: 40 }, layoutIntent: { region: "title" } },
      { id: "l1", componentType: "equation", props: { w: 120, h: 30, alignX: 70 } },
      { id: "l2", componentType: "equation", props: { w: 90, h: 30, alignX: 40 } },
      { id: "l3", componentType: "text", props: { w: 200, h: 30 } },
    ]);
    const r = layoutScene(scene, measurer, { canvasWidth: 1920, canvasHeight: 1080, safeArea: true });
    const byId = new Map(r.nodes.map((n) => [n.id, n]));
    const l1 = byId.get("l1")!;
    const l2 = byId.get("l2")!;
    const l3 = byId.get("l3")!;
    const s = l1.scale ?? 1;
    // 与题板同一讲解内容比例：屏幕比例 1.8 × 0.8。
    expect(s).toBeCloseTo(1.44);
    // 等号列对齐（允许取整误差 1px）。
    expect(Math.abs(l1.x + 70 * s - (l2.x + 40 * s))).toBeLessThanOrEqual(1);
    // 竖向依次排列，且都在标题带之下。
    expect(l2.y).toBeGreaterThan(l1.y + l1.height - 1);
    expect(l3.y).toBeGreaterThan(l2.y + l2.height - 1);
    expect(l1.y).toBeGreaterThan(byId.get("title")!.y);
    // 无锚点行与对齐块的左边缘对齐（等号列 − 最长左半边），不再居中。
    expect(Math.abs(l3.x - (l1.x + 0))).toBeLessThanOrEqual(1);
    expect(r.accumulate).toBe(true);
    expect(r.dimHistory).toBe(true);
    expect(r.pinned).toEqual(["title"]);
  });

  it("行太多一页放不下时翻页，字号不缩小，等号列跨页对齐", () => {
    const lines = Array.from({ length: 12 }, (_, i) => ({
      id: `l${i}`,
      componentType: "equation",
      props: { w: 200 + i * 10, h: 60, alignX: 100 + i * 5 },
    }));
    const r = layoutScene(derivation(lines), measurer, { canvasWidth: 800, canvasHeight: 600, safeArea: true });
    // 每页同一比例（讲解内容比例 0.8），行多不再缩小。
    expect(r.nodes.every((n) => n.scale === 0.8)).toBe(true);
    expect(r.pageStarts.length).toBeGreaterThan(0);
    expect(r.diagnostics).toEqual([]);
    const byId = new Map(r.nodes.map((n) => [n.id, n]));
    const firstOfPage2 = byId.get(r.pageStarts[0]!)!;
    // 新一页的首行回到上方（不接在上一页最后一行之后）。
    const lastOfPage1 = byId.get(`l${Number(firstOfPage2.id.slice(1)) - 1}`)!;
    expect(firstOfPage2.y).toBeLessThan(lastOfPage1.y);
    // 等号列跨页一致。
    const col = (id: string, alignX: number) => byId.get(id)!.x + alignX * (byId.get(id)!.scale ?? 1);
    expect(Math.abs(col("l0", 100) - col(firstOfPage2.id, 100 + Number(firstOfPage2.id.slice(1)) * 5))).toBeLessThanOrEqual(1);
  });
});

describe("layout 可插拔策略", () => {
  it("布局注册表含 9 种策略", () => {
    expect(Object.keys(layoutStrategies).sort()).toEqual([
      "board",
      "center",
      "compare",
      "derivation",
      "flow",
      "grid",
      "lecture",
      "table",
      "timeline",
    ]);
  });

  it("options.strategy 覆盖默认策略", () => {
    const custom: LayoutStrategy = {
      id: "custom",
      accumulate: true,
      layout(scene, sizes, ctx) {
        const canvas = ctx.base;
        return {
          nodes: scene.nodes.map((n, i) => ({ id: n.id, x: 0, y: i * 10, width: sizes.get(n.id)!.width, height: sizes.get(n.id)!.height })),
          canvas,
        };
      },
    };
    const scene: Scene = {
      id: "s1",
      layout: { template: "center" },
      nodes: [
        { id: "a", componentType: "text", props: { text: "甲" } },
        { id: "b", componentType: "text", props: { text: "乙" } },
      ],
      beats: [],
    };
    const r = layoutScene(scene, naiveMeasurer, { canvasWidth: 800, canvasHeight: 600, strategy: custom });
    expect(r.accumulate).toBe(true);
    expect(r.nodes.map((n) => n.y)).toEqual([0, 10]);
  });
});
