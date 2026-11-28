import { describe, expect, it } from "vitest";
import { FLOW_ICON_IDS, type KernelNode } from "@aniany/contracts";
import { flowChartRecipe, hasFlowIcon, type FlowChartProps } from "../src/index";

const props: FlowChartProps = {
  nodes: [
    { id: "g", kind: "given", text: "初速度 20 m/s，加速度大小 4 m/s²", stepRef: "s1" },
    { id: "t", kind: "step", text: "停车时间 t停 = v0/|a| = 20/4 = 5 s", stepRef: "s2" },
    { id: "q", kind: "decision", text: "6 s 比 5 s 长吗？", stepRef: "s3" },
    { id: "w", kind: "wrong", text: "直接代入 t = 6 s，得 48 m", detail: "错在把 6 s 全当成运动时间", stepRef: "s3" },
    { id: "x", kind: "result", text: "只算前 5 s：x = v0²/(2|a|) = 50 m", stepRef: "s4" },
  ],
  edges: [
    { id: "e1", from: "g", to: "t", label: "车什么时候停？" },
    { id: "e2", from: "t", to: "q", label: "和 6 s 比" },
    { id: "e3", from: "q", to: "w", label: "直接套公式" },
    { id: "e4", from: "q", to: "x", label: "是：后 1 s 不动" },
  ],
};

const ctx = { entityId: "s:f", ref: (id: string) => (id === "root" ? "s:f" : `s:f#${id}`) };

function texts(node: KernelNode): string[] {
  if (node.kind === "leaf") return node.shape.kind === "text" ? [node.shape.runs.map((run) => run.text).join("")] : [];
  if (node.kind === "transform") return texts(node.child);
  return node.children.flatMap(texts);
}

function find(node: KernelNode, id: string): KernelNode | undefined {
  if (node.kind !== "transform" && node.id === id) return node;
  const children = node.kind === "group" ? node.children : node.kind === "transform" ? [node.child] : [];
  for (const child of children) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return undefined;
}

/** 组内第一条路径的起点（用来比较节点的上下 / 左右位置）。 */
function origin(node: KernelNode | undefined): { x: number; y: number } {
  const leaf = (n: KernelNode | undefined): KernelNode | undefined => (!n ? undefined : n.kind === "leaf" ? n : n.kind === "group" ? n.children.map(leaf).find(Boolean) : leaf(n.child));
  const hit = leaf(node);
  const d = hit?.kind === "leaf" && hit.shape.kind === "path" ? hit.shape.d : "";
  const [x, y] = d.slice(1).split(/[ A-Z]/).map(Number);
  return { x: x!, y: y! };
}

function textsOf(node: KernelNode | undefined): string[] {
  if (!node) return [];
  if (node.kind === "leaf") return node.shape.kind === "text" ? [node.shape.runs.map((run) => run.text).join("")] : [];
  if (node.kind === "transform") return textsOf(node.child);
  return node.children.flatMap(textsOf);
}

describe("解题流程图组件（visual.flow）", () => {
  it("合同里的每个图标都有 kernel 资产", () => {
    for (const id of FLOW_ICON_IDS) expect(hasFlowIcon(id)).toBe(true);
    expect(hasFlowIcon("no-such-icon")).toBe(false);
  });

  it("主线自上而下，错误思路在右侧", () => {
    const recipe = flowChartRecipe();
    const root = recipe.expand(props, ctx);
    const at = (id: string) => origin(find(root, `s:f#n-${id}`));
    expect(at("g").y).toBeLessThan(at("t").y);
    expect(at("t").y).toBeLessThan(at("q").y);
    expect(at("q").y).toBeLessThan(at("x").y);
    expect(at("w").x).toBeGreaterThan(at("q").x);
    expect(at("w").y).toBeLessThan(at("x").y);
    // 短节点比长节点窄，但都在同一条中心线上。
    expect(at("q").x).toBeGreaterThan(at("g").x);
    const size = recipe.measure!(props)!;
    expect(size.width).toBeGreaterThan(0);
    const noWrong = { nodes: props.nodes.filter((n) => n.kind !== "wrong"), edges: props.edges.filter((e) => e.to !== "w") };
    expect(recipe.measure!(noWrong)!.width).toBeLessThan(size.width);
  });

  it("节点/边/叉都声明可寻址部件", () => {
    const recipe = flowChartRecipe();
    const parts = recipe.parts!(props);
    expect(parts.find((p) => p.name === "a-e3")).toMatchObject({ dependsOn: ["n-q", "n-w"], enter: "draw" });
    expect(parts.find((p) => p.name === "x-w")).toMatchObject({ dependsOn: ["n-w"], enter: "draw" });
    expect(parts.find((p) => p.name === "n-g")).toMatchObject({ enter: "pop", origin: expect.any(Object) });
    const root = recipe.expand(props, ctx);
    for (const part of parts) expect(find(root, `s:f#${part.name}`)).toBeDefined();
  });

  it("数字与单位不被拆到两行", () => {
    const root = flowChartRecipe().expand(props, ctx);
    const given = textsOf(find(root, "s:f#n-g"));
    expect(given.some((line) => line.includes("20 m/s"))).toBe(true);
    expect(given.some((line) => line.includes("4 m/s²"))).toBe(true);
    expect(given.every((line) => !line.endsWith("m/") && !line.startsWith("s²"))).toBe(true);
    const step = textsOf(find(root, "s:f#n-t"));
    expect(step.some((line) => line.includes("v0/|a|"))).toBe(true);
  });


  it("蛇形布局：两列、行内横向、行尾换行", () => {
    const recipe = flowChartRecipe();
    const nodes = Array.from({ length: 6 }, (_, i) => ({
      id: `n${i}`,
      kind: (i === 5 ? "result" : "step") as "step" | "result",
      text: `步骤 ${i} 的说明文字`,
      stepRef: `s${i}`,
    }));
    const chart = { nodes, edges: nodes.slice(1).map((node, i) => ({ id: `e${i}`, from: `n${i}`, to: node.id })), mode: "solve" as const };
    const column = recipe.measure!({ ...chart })!;
    const snake = recipe.measure!({ ...chart, orientation: "snake" as const })!;
    expect(snake.width).toBeGreaterThan(column.width);
    expect(snake.height).toBeLessThan(column.height);
    const root = recipe.expand({ ...chart, orientation: "snake" }, ctx);
    const at = (id: string) => origin(find(root, `s:f#n-${id}`));
    expect(at("n0").y).toBeCloseTo(at("n1").y, 0);
    expect(at("n0").x).toBeLessThan(at("n1").x);
    expect(at("n2").x).toBeGreaterThan(at("n3").x);
    expect(at("n1").y).toBeLessThan(at("n2").y);
    expect(at("n4").x).toBeLessThan(at("n5").x);
  });

  it("蛇形同行边放不下的标签不画", () => {
    const label = "这是一个很长很长的同行边标签";
    const nodes = Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, kind: "step" as const, text: `步骤 ${i}`, stepRef: `s${i}` }));
    const edges = nodes.slice(1).map((node, i) => ({ id: `e${i}`, from: `n${i}`, to: node.id, label }));
    const root = flowChartRecipe().expand({ nodes, edges, mode: "solve", orientation: "snake" }, ctx);
    expect(texts(root)).not.toContain(label);
  });

  it("有错误分支时退回竖列", () => {
    const recipe = flowChartRecipe();
    const column = recipe.measure!(props)!;
    const snake = recipe.measure!({ ...props, orientation: "snake" })!;
    expect(snake).toEqual(column);
  });

  it("compact 版式更窄且保留全部节点", () => {
    const recipe = flowChartRecipe();
    const compact = { ...props, compact: true };
    expect(recipe.measure!(compact)!.width).toBeLessThan(recipe.measure!(props)!.width);
    expect(recipe.parts!(compact).filter((part) => part.name.startsWith("n-")).length).toBe(props.nodes.length);
    const root = recipe.expand(compact, ctx);
    for (const node of props.nodes) expect(find(root, `s:f#n-${node.id}`)).toBeDefined();
  });

  it("图标加宽节点；未知图标不占位", () => {
    const recipe = flowChartRecipe();
    const small: FlowChartProps = {
      mode: "procedure",
      nodes: [
        { id: "g", kind: "given", text: "这是一个比较长的节点文字需要更长一点", stepRef: "s1" },
        { id: "r", kind: "result", text: "完成", stepRef: "s2" },
      ],
      edges: [{ id: "e", from: "g", to: "r" }],
    };
    const withIcon = { ...small, nodes: small.nodes.map((node) => (node.id === "g" ? { ...node, icon: "prepare" } : node)) };
    const unknown = { ...small, nodes: small.nodes.map((node) => (node.id === "g" ? { ...node, icon: "no-such-icon" } : node)) };
    expect(recipe.measure!(withIcon)!.width).toBeGreaterThan(recipe.measure!(small)!.width);
    expect(recipe.measure!(unknown)!.width).toBe(recipe.measure!(small)!.width);
    expect(recipe.expand(withIcon, ctx)).toBeDefined();
  });

  it("procedure 图例用操作词", () => {
    const root = flowChartRecipe().expand({ ...props, mode: "procedure" }, ctx);
    const all = textsOf(root);
    expect(all).toContain("准备");
    expect(all).toContain("步骤");
    expect(all).toContain("完成");
    expect(all).not.toContain("计算");
  });

  it("detail 作为第二行渲染", () => {
    const root = flowChartRecipe().expand(props, ctx);
    const wrong = textsOf(find(root, "s:f#n-w"));
    expect(wrong).toContain("直接代入 t = 6 s，得 48 m");
    expect(wrong).toContain("错在把 6 s 全当成运动时间");
  });

  it("多个错误节点纵向排开", () => {
    const more = {
      ...props,
      nodes: [...props.nodes, { id: "w2", kind: "wrong" as const, text: "忽略停车条件，继续代 6 s", stepRef: "s3" }],
      edges: [...props.edges, { id: "e5", from: "q", to: "w2", label: "忽略停车" }],
    };
    const root = flowChartRecipe().expand(more, ctx);
    const first = origin(find(root, "s:f#n-w"));
    const second = origin(find(root, "s:f#n-w2"));
    expect(second.y).toBeGreaterThan(first.y);
  });

  it("长文字按节点宽度换行：节点变高、后面的节点随之下移", () => {
    const recipe = flowChartRecipe();
    const long = { ...props, nodes: props.nodes.map((n) => (n.id === "t" ? { ...n, text: "停车时间等于初速度除以加速度大小，代入数值得到二十除以四，也就是五秒钟" } : n)) };
    expect(recipe.measure!(long)!.height).toBeGreaterThan(recipe.measure!(props)!.height);
  });
});
