import { describe, expect, it } from "vitest";
import type { Scene } from "@aniany/contracts";
import { buildTimeline } from "../src/index";

function scene(sentences: string[] | undefined): Scene {
  return {
    id: "s1",
    layout: { template: "stack" },
    nodes: [{ id: "n1", componentType: "text", props: { text: "x" } }],
    beats: [
      {
        id: "b1",
        narration: { text: "a。b。c。", ...(sentences ? { sentences } : {}) },
        timeline: [],
      },
    ],
  };
}

describe("timeline 图元自动展开", () => {
  it("没有显式部件变化时按结构自动出场", () => {
    const s: Scene = {
      id: "s1",
      layout: { template: "center" },
      nodes: [{ id: "n1", beatId: "b1", componentType: "diagram", props: {} }],
      beats: [{ id: "b1", narration: { text: "图。" }, timeline: [] }],
    };
    const partSpecs = new Map([
      [
        "s1:n1",
        [
          { name: "b1", enter: "pop" as const, origin: { x: 10, y: 10 } },
          { name: "w1", enter: "draw" as const },
          { name: "a1", enter: "fade" as const },
        ],
      ],
    ]);
    const { entries } = buildTimeline([s], new Map(), undefined, undefined, partSpecs);
    const shows = entries.flatMap((entry) => (entry.kind === "show" && entry.nodeId.startsWith("s1:n1#") ? [entry.nodeId] : []));
    expect(shows).toEqual([]);
    expect(entries.find((entry) => entry.kind === "tween" && entry.nodeId === "s1:n1#b1")).toMatchObject({ property: "scale" });
    expect(entries.find((entry) => entry.kind === "tween" && entry.nodeId === "s1:n1#w1")).toMatchObject({ property: "draw" });
    expect(entries.find((entry) => entry.kind === "tween" && entry.nodeId === "s1:n1#a1")).toMatchObject({ property: "opacity" });
  });
});

describe("timeline 逐句铺字幕", () => {
  it("多句拆成连续 narration 条目", () => {
    const { entries } = buildTimeline([scene(["先看这个方程", "移项", "得到结果"])], new Map());
    const narrations = entries.filter((e) => e.kind === "narration");
    expect(narrations).toHaveLength(3);
    expect(narrations[0]).toMatchObject({ text: "先看这个方程", sentenceIndex: 0 });
    expect(narrations[1]).toMatchObject({ text: "移项", sentenceIndex: 1 });
    expect(narrations[2]).toMatchObject({ text: "得到结果", sentenceIndex: 2 });
    // 句子时间连续：后一句 at = 前一句 at + duration。
    expect(narrations[1]!.at).toBe(narrations[0]!.at + narrations[0]!.duration);
  });

  it("sentences 缺失时退化为整段单句", () => {
    const { entries } = buildTimeline([scene(undefined)], new Map());
    const narrations = entries.filter((e) => e.kind === "narration");
    expect(narrations).toHaveLength(1);
    expect(narrations[0]!.text).toBe("a。b。c。");
    expect(narrations[0]!.sentenceIndex).toBe(0);
  });
});

describe("timeline 模板感知的显示策略", () => {
  function twoNodeScene(template: string): Scene {
    return {
      id: "s1",
      layout: { template },
      nodes: [
        { id: "n-b1", componentType: "text", props: { text: "甲" } },
        { id: "n-b2", componentType: "text", props: { text: "乙" } },
      ],
      beats: [
        { id: "b1", narration: { text: "一" }, timeline: [] },
        { id: "b2", narration: { text: "二" }, timeline: [] },
      ],
    };
  }

  it("center：显示新节点时隐藏上一个（原地替换）", () => {
    const { entries } = buildTimeline([twoNodeScene("stack")], new Map());
    expect(entries.some((e) => e.kind === "hide" && e.nodeId === "s1:n-b1")).toBe(true);
  });

  it("flow：累积显示，不隐藏上一个", () => {
    const { entries } = buildTimeline([twoNodeScene("flow")], new Map(), undefined, new Map([["s1", { accumulate: true }]]));
    expect(entries.some((e) => e.kind === "hide" && e.nodeId === "s1:n-b1")).toBe(false);
    const shown = entries.flatMap((e) => (e.kind === "show" && e.nodeId.startsWith("s1:n-") ? [e.nodeId] : []));
    expect(shown).toEqual(["s1:n-b1", "s1:n-b2"]);
  });

  it("累积板书把上一行变淡而非隐藏", () => {
    const { entries } = buildTimeline(
      [twoNodeScene("derivation")],
      new Map(),
      undefined,
      new Map([["s1", { accumulate: true, dimHistory: true }]])
    );
    expect(entries.some((e) => e.kind === "hide" && e.nodeId === "s1:n-b1")).toBe(false);
    const dim = entries.find((e) => e.kind === "tween" && e.nodeId === "s1:n-b1");
    expect(dim).toMatchObject({ property: "opacity" });
    const keyframes = dim?.kind === "tween" ? dim.keyframes : [];
    expect(keyframes[0]!.value).toBe(1);
    expect(keyframes.at(-1)!.value).toBeLessThan(1);
    // 新的一行不会被变淡。
    expect(entries.some((e) => e.kind === "tween" && e.nodeId === "s1:n-b2")).toBe(false);
  });

  it("翻页时上一页淡出，常驻不翻走", () => {
    const base = twoNodeScene("flow");
    const scene3: Scene = {
      ...base,
      nodes: [
        { id: "title", beatId: "b1", componentType: "text", props: { text: "标题" } },
        ...base.nodes,
        { id: "n-b3", componentType: "text", props: { text: "丙" } },
      ],
      beats: [...base.beats, { id: "b3", narration: { text: "三" }, timeline: [] }],
    };
    const { entries } = buildTimeline(
      [scene3],
      new Map(),
      undefined,
      new Map([["s1", { accumulate: true, pinned: ["title"], pageStarts: ["n-b3"] }]])
    );
    const hides = entries.flatMap((e) => (e.kind === "hide" && !e.nodeId.startsWith("scene:") ? [e.nodeId] : []));
    expect(hides).toEqual(["s1:n-b1", "s1:n-b2"]);
    const atOf = (kind: "show" | "hide", nodeId: string) =>
      entries.flatMap((e) => (e.kind === kind && e.nodeId === nodeId ? [e.at] : []))[0];
    expect(atOf("hide", "s1:n-b1")).toBe(atOf("show", "s1:n-b3"));
  });

  it("原地替换 + 分页信号：任何节点都不会被重复隐藏", () => {
    const base = twoNodeScene("center");
    const scene3: Scene = {
      ...base,
      nodes: [...base.nodes, { id: "n-b3", componentType: "text", props: { text: "丙" } }],
      beats: [...base.beats, { id: "b3", narration: { text: "三" }, timeline: [] }],
    };
    const { entries } = buildTimeline([scene3], new Map(), undefined, new Map([["s1", { accumulate: false, pageStarts: ["n-b3"] }]]));
    const hides = entries.flatMap((e) => (e.kind === "hide" && !e.nodeId.startsWith("scene:") ? [e.nodeId] : []));
    expect(new Set(hides).size).toBe(hides.length);
    expect(hides).toEqual(["s1:n-b1", "s1:n-b2"]);
  });

  it("临时节点随分镜淡入淡出", () => {
    const base = twoNodeScene("center");
    const withTip: Scene = {
      ...base,
      nodes: [...base.nodes, { id: "tip", beatId: "b1", componentType: "text", props: { text: "讲解" } }],
    };
    const { entries, beatSpans } = buildTimeline(
      [withTip],
      new Map(),
      undefined,
      new Map([["s1", { accumulate: false, transient: ["tip"] }]])
    );
    const of = (kind: "show" | "hide", nodeId: string) =>
      entries.flatMap((e) => ((e.kind === "show" || e.kind === "hide") && e.kind === kind && e.nodeId === nodeId ? [e] : []));
    const b1 = beatSpans.find((b) => b.beatId === "b1")!;
    expect(of("show", "s1:tip").map((e) => e.at)).toEqual([b1.start]);
    expect(of("hide", "s1:tip").map((e) => e.at)).toEqual([b1.end]);
    // b2 出现时替换 n-b1；临时节点只隐藏一次。
    expect(of("hide", "s1:n-b1")).toHaveLength(1);
    expect(of("hide", "s1:tip")).toHaveLength(1);
  });

  it("常驻节点不被原地替换隐藏", () => {
    const base = twoNodeScene("lecture");
    const withTitle: Scene = {
      ...base,
      nodes: [{ id: "title", beatId: "b1", componentType: "text", props: { text: "标题" } }, ...base.nodes],
    };
    const { entries } = buildTimeline(
      [withTitle],
      new Map(),
      undefined,
      new Map([["s1", { accumulate: false, pinned: ["title"] }]])
    );
    expect(entries.some((e) => e.kind === "show" && e.nodeId === "s1:title")).toBe(true);
    expect(entries.some((e) => e.kind === "hide" && e.nodeId === "s1:title")).toBe(false);
    // 内容节点之间仍是原地替换。
    expect(entries.some((e) => e.kind === "hide" && e.nodeId === "s1:n-b1")).toBe(true);
  });
});

describe("timeline 公式 term 节奏", () => {
  it("不变项先出现，整行一次滑移出齐", () => {
    const scene: Scene = {
      id: "s1",
      layout: { template: "center" },
      nodes: [{ id: "n-b1", componentType: "equation", props: { latex: "x" } }],
      beats: [{ id: "b1", narration: { text: "一" }, timeline: [] }],
    };
    const morphs = new Map([
      [
        "s1:n-b1",
        [
          { id: "t0", text: "2x", changed: false, fromRelX: 0, toRelX: 0 },
          { id: "t1", text: "=", changed: false, fromRelX: 10, toRelX: 30 },
          { id: "t2", text: "7", changed: false, fromRelX: 20, toRelX: 50 },
          { id: "t3", text: "-3", changed: true, toRelX: 70 },
        ],
      ],
    ]);
    const { entries } = buildTimeline([scene], new Map(), morphs);
    const at = new Map(
      entries.flatMap((e) => (e.kind === "show" && e.nodeId.includes("#") ? [[e.nodeId.split("#")[1]!, e.at] as const] : []))
    );
    expect(at.get("t2")! - at.get("t0")!).toBeLessThanOrEqual(100);
    // 变化项在不变项起步后、一次滑移时长（400ms）内出现。
    expect(at.get("t3")!).toBeGreaterThan(at.get("t0")!);
    expect(at.get("t3")! - at.get("t0")!).toBeLessThan(400);
  });
});

describe("timeline 翻页与公式 morph", () => {
  it("新一页的公式只淡入，不从上一页的位置飞过来", () => {
    const scene: Scene = {
      id: "s1",
      layout: { template: "derivation" },
      nodes: [
        { id: "n-b1", componentType: "equation", props: { latex: "x" } },
        { id: "n-b2", componentType: "equation", props: { latex: "x" } },
      ],
      beats: [
        { id: "b1", narration: { text: "一" }, timeline: [] },
        { id: "b2", narration: { text: "二" }, timeline: [] },
      ],
    };
    const morphs = new Map([
      ["s1:n-b1", [{ id: "t0", text: "x", changed: false, toRelX: 0 }]],
      ["s1:n-b2", [{ id: "t0", text: "x", changed: false, fromRelX: 0, fromRelY: -200, toRelX: 0 }]],
    ]);
    const paged = buildTimeline([scene], new Map(), morphs, new Map([["s1", { accumulate: true, pageStarts: ["n-b2"] }]]));
    expect(paged.entries.some((e) => e.kind === "move")).toBe(false);
    const samePage = buildTimeline([scene], new Map(), morphs, new Map([["s1", { accumulate: true }]]));
    expect(samePage.entries.some((e) => e.kind === "move")).toBe(true);
  });
});

describe("timeline 换幕交叉淡入淡出", () => {
  function oneScene(id: string): Scene {
    return {
      id,
      layout: { template: "center" },
      nodes: [{ id: "n-b1", componentType: "text", props: { text: "甲" } }],
      beats: [{ id: "b1", narration: { text: "一" }, timeline: [] }],
    };
  }

  it("非首幕 show 与幕末 hide 带 fade", () => {
    const { entries } = buildTimeline([oneScene("s1"), oneScene("s2")], new Map());
    const groupShows = entries.filter((e) => e.kind === "show" && e.nodeId.startsWith("scene:"));
    expect(groupShows.map((e) => (e.kind === "show" ? e.fade : undefined))).toEqual([undefined, 240]);
    const groupHides = entries.filter((e) => e.kind === "hide" && e.nodeId.startsWith("scene:"));
    expect(groupHides.length).toBe(2);
    expect(groupHides.every((e) => e.kind === "hide" && e.fade === 240)).toBe(true);
  });
});
