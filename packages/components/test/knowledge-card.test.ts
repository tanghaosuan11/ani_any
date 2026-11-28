import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
import { entryRecipe, knowledgeCardRecipe } from "../src/index";

const ctx = { entityId: "ui:card", ref: (localId: string) => (localId === "root" ? "ui:card" : `ui:card#${localId}`) };

function texts(node: KernelNode): string[] {
  if (node.kind === "leaf") return node.shape.kind === "text" ? [node.shape.runs.map((r) => r.text).join("")] : [];
  if (node.kind === "transform") return texts(node.child);
  return node.children.flatMap(texts);
}

describe("知识卡片（visual.reference）", () => {
  // 输入是事实：概念（含定义）+ 概念间关系；关系图与条目由组件自己生成。
  const props = {
    title: "知识关系",
    concepts: [
      { id: "c1", label: "审判监督程序", description: "对已经发生法律效力的判决、裁定，发现确有错误时依法重新审判的程序，也称再审程序。" },
      { id: "c2", label: "另行组成合议庭" },
    ],
    relations: [{ id: "r1", kind: "包含", fromRef: "c1", toRef: "c2" }],
  };

  it("卡片含标题、关系图与定义", () => {
    const card = knowledgeCardRecipe();
    const size = card.measure!(props)!;
    expect(size.width).toBe(720);
    const all = texts(card.expand(props, ctx));
    expect(all).toContain("知识关系");
    expect(all).toContain("审判监督程序");
    expect(all.filter((t) => t.length > 0 && "对已经发生法律效力的判决".startsWith(t.slice(0, 4))).length).toBeGreaterThan(0);
    // 关系图的概念名也在卡片内（复用关系图组件展开）。
    expect(all).toContain("另行组成合议庭");
  });

  it("进度部件包含 n/N", () => {
    const card = knowledgeCardRecipe();
    const withProgress = { ...props, progress: 3, progressLabel: "概念" };
    expect(card.parts!(withProgress).map((part) => part.name)).toEqual(expect.arrayContaining(["progress-1", "progress-2", "progress-3"]));
    const all = texts(card.expand(withProgress, ctx));
    expect(all).toEqual(expect.arrayContaining(["概念 1 / 3", "概念 2 / 3", "概念 3 / 3"]));
  });

  it("测量高度随内容增长；没有关系图时更矮", () => {
    const card = knowledgeCardRecipe();
    const withDiagram = card.measure!(props)!.height;
    const withoutDiagram = card.measure!({ ...props, relations: [] })!.height;
    expect(withDiagram).toBeGreaterThan(withoutDiagram);
  });

  it("底板是带圆角的矩形，占满卡片尺寸", () => {
    const card = knowledgeCardRecipe();
    const node = card.expand(props, ctx);
    if (node.kind !== "group") throw new Error("应为 group");
    const bg = node.children[0]!;
    if (bg.kind !== "leaf" || bg.shape.kind !== "rect") throw new Error("首个子节点应为底板");
    expect(bg.shape.size).toEqual({ width: 720, height: card.measure!(props)!.height });
  });
});

describe("知识卡片：给定盒子时占满盒子", () => {
  const many = {
    title: "知识关系",
    concepts: Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, label: `概念${i}`, description: "这是一段比较长的定义文字，用来把卡片撑高，检验放不下时整体缩小并重新折行。".repeat(2) })),
    relations: [{ id: "r1", kind: "包含", fromRef: "c0", toRef: "c1" }],
  };

  it("测量 = 盒子尺寸；底板占满盒子", () => {
    const box = { width: 711, height: 400 };
    const card = knowledgeCardRecipe();
    expect(card.measure!(many, { box })).toEqual(box);
    const node = card.expand(many, { ...ctx, box });
    if (node.kind !== "group") throw new Error("应为 group");
    const bg = node.children[0]!;
    if (bg.kind !== "leaf" || bg.shape.kind !== "rect") throw new Error("首个子节点应为底板");
    expect(bg.shape.size).toEqual(box);
  });

  it("内容放不下时整体缩小；内容少时不缩小", () => {
    const box = { width: 711, height: 400 };
    const scaleOf = (props: object) => {
      const node = knowledgeCardRecipe().expand(props, { ...ctx, box });
      if (node.kind !== "group") throw new Error("应为 group");
      const content = node.children[1]!;
      if (content.kind !== "transform") throw new Error("第二个子节点应为内容");
      return content.matrix.a;
    };
    expect(scaleOf(many)).toBeLessThan(1);
    expect(scaleOf({ title: "知识关系", concepts: [{ id: "c", label: "甲" }] })).toBe(1);
  });
});

describe("知识卡片：显示模式（讲解时一幕逐条讲，回看时紧凑）", () => {
  const props = {
    title: "知识关系",
    concepts: [
      { id: "c1", label: "审判监督程序", description: "对已经发生法律效力的判决、裁定依法重新审判的程序。" },
      { id: "c2", label: "另行组成合议庭", description: "再审时由原审以外的审判人员组成合议庭。" },
    ],
    relations: [{ id: "r1", kind: "包含", fromRef: "c1", toRef: "c2" }],
  };
  const card = knowledgeCardRecipe();
  const textsOf = (p: object) => texts(card.expand(p, ctx));

  it("小关系图卡片铺宽", () => {
    const size = knowledgeCardRecipe().measure!({ ...props, mode: "diagram" }, { maxWidth: 1500 })!;
    expect(size.width).toBeGreaterThan(1000);
  });

  it("diagram：只画关系图（没有标题与定义）", () => {
    const all = textsOf({ ...props, mode: "diagram" });
    expect(all).not.toContain("知识关系");
    expect(all.some((t) => t.startsWith("对已经发生"))).toBe(false);
    expect(all).toContain("审判监督程序");
  });

  it("concept 只画名称与定义", () => {
    const all = textsOf({ concepts: [props.concepts[0]], relations: props.relations, mode: "concept" });
    expect(all[0]).toBe("审判监督程序");
    expect(all.join("")).toContain("依法重新审判的程序");
    expect(all).not.toContain("另行组成合议庭");
  });

  it("concept 模式保留完整关系图，只显示 focus 的定义", () => {
    const all = textsOf({ ...props, mode: "concept", focus: "c1" });
    expect(all).toContain("审判监督程序");
    expect(all).toContain("另行组成合议庭");
    expect(all.join("")).toContain("依法重新审判的程序");
    expect(all.join("")).not.toContain("再审时由原审以外");
  });

  it("focus 模式把每条定义声明为独立部件", () => {
    const focusProps = { ...props, mode: "focus" as const };
    const parts = card.parts!(focusProps).map((part) => part.name);
    expect(parts).toEqual(expect.arrayContaining(["e-c1", "e-c2", "r-r1", "def-c1", "def-c2"]));
    const root = card.expand(focusProps, ctx);
    expect(JSON.stringify(root)).toContain('"id":"ui:card#def-c1"');
    expect(JSON.stringify(root)).toContain('"id":"ui:card#def-c2"');
  });

  it("compact 不带定义，卡片更矮", () => {
    const all = textsOf({ ...props, mode: "compact" });
    expect(all).toContain("知识关系");
    expect(all).toContain("审判监督程序  ·  另行组成合议庭");
    expect(all.some((t) => t.startsWith("对已经发生"))).toBe(false);
    expect(card.measure!({ ...props, mode: "compact" })!.height).toBeLessThan(card.measure!(props)!.height);
  });
});

describe("入口按钮（visual.entry）", () => {
  it("圆形图标按钮：固定尺寸，只画图标不画文字", () => {
    const entry = entryRecipe();
    expect(entry.measure!({ icon: "book", label: "知识关系" })).toEqual({ width: 37, height: 37 });
    const node = entry.expand({ icon: "book", label: "知识关系" }, ctx);
    expect(texts(node)).toEqual([]);
    if (node.kind !== "group") throw new Error("应为 group");
    expect(node.children.map((c) => (c.kind === "leaf" ? c.shape.kind : c.kind))).toEqual(["ellipse", "path"]);
  });
});

describe("知识卡片转发关系图部件", () => {
  const props = {
    concepts: [
      { id: "c1", label: "甲" },
      { id: "c2", label: "乙" },
    ],
    relations: [{ id: "r1", kind: "包含", fromRef: "c1", toRef: "c2" }],
    mode: "diagram" as const,
  };

  it("展开后部件 id 不加前缀", () => {
    const card = knowledgeCardRecipe();
    expect(card.parts!(props).map((p) => p.name)).toEqual(["e-c1", "e-c2", "r-r1"]);
    const ids = JSON.stringify(card.expand(props, ctx)).match(/"id":"ui:card#[^"]+"/g) ?? [];
    expect(ids).toEqual(expect.arrayContaining(['"id":"ui:card#e-c1"', '"id":"ui:card#r-r1"']));
    expect(card.parts!({ ...props, mode: "concept", focus: "c1" }).map((part) => part.name)).toEqual(["e-c1", "e-c2", "r-r1"]);
  });
});
