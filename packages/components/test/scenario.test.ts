import { describe, expect, it } from "vitest";
import { scenarioPartNames, type KernelNode } from "@aniany/contracts";
import { scenarioRecipe, type ScenarioProps } from "../src/index";

const props: ScenarioProps = {
  columns: [
    { id: "c0", title: "当事人", entities: ["gao"] },
    { id: "c1", title: "一审", entities: ["court", "judgment"] },
    { id: "c2", title: "二审", entities: ["city"] },
  ],
  entities: [
    { id: "gao", kind: "person", label: "高某" },
    { id: "court", kind: "institution", label: "县法院" },
    { id: "judgment", kind: "document", label: "一审判决" },
    { id: "city", kind: "group", label: "合议庭", members: ["neutral", "primary"] },
  ],
  tags: [{ id: "term", entity: "judgment", text: "4 年", tone: "warn" }],
  relations: [
    { id: "appeal", from: "gao", to: "court", label: "上诉" },
    { id: "raise", from: "city", to: "gao", label: "上诉不加刑", blocked: true },
    { id: "issue", from: "court", to: "judgment" },
  ],
  marks: [{ id: "x", entity: "judgment", kind: "cross" }],
};

const ctx = { entityId: "s:n", ref: (id: string) => (id === "root" ? "s:n" : `s:n#${id}`) };

function ids(node: KernelNode, out: string[] = []): string[] {
  if (node.kind !== "transform" && node.id) out.push(node.id);
  if (node.kind === "group") for (const child of node.children) ids(child, out);
  if (node.kind === "transform") ids(node.child, out);
  return out;
}

function texts(node: KernelNode, out: string[] = []): string[] {
  if (node.kind === "leaf" && node.shape.kind === "text") out.push(...node.shape.runs.map((run) => run.text));
  if (node.kind === "group") for (const child of node.children) texts(child, out);
  if (node.kind === "transform") texts(node.child, out);
  return out;
}

describe("情景图组件（visual.scenario）", () => {
  it("每个元素都是可寻址子部件", () => {
    const recipe = scenarioRecipe();
    const kernelIds = ids(recipe.expand(props, ctx));
    for (const name of scenarioPartNames(props)) expect(kernelIds).toContain(`s:n#${name}`);
    expect(recipe.parts!(props).map((p) => p.name)).toEqual(scenarioPartNames(props));
  });

  it("测量与展开同源，跨列关系留拱形", () => {
    const recipe = scenarioRecipe();
    const size = recipe.measure!(props)!;
    expect(size.width).toBe(16 * 2 + 3 * 150 + 2 * 120);
    const noArch = { ...props, relations: props.relations!.filter((r) => r.id !== "raise") };
    expect(recipe.measure!(noArch)!.height).toBe(size.height - 56);
  });

  it("显示讲解进度", () => {
    const root = scenarioRecipe().expand({ ...props, progress: "3 / 5" }, ctx);
    expect(texts(root)).toContain("3 / 5");
  });

  it("被拦住的关系无箭头", () => {
    const root = scenarioRecipe().expand(props, ctx);
    if (root.kind !== "group") throw new Error("应为 group");
    const blocked = root.children.find((c) => c.kind === "group" && c.id === "s:n#r-raise");
    if (!blocked || blocked.kind !== "group") throw new Error("应有被拦住的关系");
    const strokes = blocked.children.flatMap((c) => (c.kind === "leaf" ? c.paint.filter((p) => p.kind === "stroke") : []));
    expect(strokes.some((s) => s.kind === "stroke" && s.dash)).toBe(true);
    const fills = blocked.children.flatMap((c) => (c.kind === "leaf" && c.shape.kind === "path" ? c.paint.filter((p) => p.kind === "fill" && p.token === "accent.error") : []));
    expect(fills).toEqual([]);
  });
});
