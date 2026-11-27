import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
import { objectsRecipe, type ObjectSceneProps } from "../src/index";

const ctx = { entityId: "s:n", ref: (id: string) => (id === "root" ? "s:n" : `s:n#${id}`) };
const props: ObjectSceneProps = {
  title: "规则",
  layout: "row",
  items: [
    { id: "a", kind: "card", label: "出牌", detail: "和桌面牌同色或同数字" },
    { id: "b", kind: "object", label: "摸牌", tone: "primary" },
  ],
  relations: [{ id: "r1", from: "a", to: "b", kind: "arrow" }],
};

function texts(node: KernelNode): string[] {
  if (node.kind === "leaf") return node.shape.kind === "text" ? [node.shape.runs.map((run) => run.text).join("")] : [];
  if (node.kind === "transform") return texts(node.child);
  return node.children.flatMap(texts);
}

describe("通用卡片场景（visual.objects）", () => {
  it("声明 visual.objects 并给出行 / 列尺寸", () => {
    const recipe = objectsRecipe();
    expect(recipe.implements).toContain("visual.objects");
    const row = recipe.measure!(props)!;
    const column = recipe.measure!({ ...props, layout: "column" })!;
    expect(row.width).toBeGreaterThan(column.width);
    expect(column.height).toBeGreaterThan(row.height);
  });

  it("卡片、关系和标题都渲染", () => {
    const all = texts(objectsRecipe().expand(props, ctx));
    expect(all).toContain("规则");
    expect(all).toContain("出牌");
    expect(all).toContain("和桌面牌同色或同数字");
    expect(all).toContain("摸牌");
  });

  it("部件按 i- / r- 声明并依赖两端", () => {
    const parts = objectsRecipe().parts!(props);
    expect(parts.map((part) => part.name)).toEqual(expect.arrayContaining(["title", "i-a", "i-b", "r-r1"]));
    expect(parts.find((part) => part.name === "r-r1")?.dependsOn).toEqual(["i-a", "i-b"]);
  });
});
