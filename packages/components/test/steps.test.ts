import { describe, expect, it } from "vitest";
import { stepsRecipe } from "../src/index";

const ctx = {
  entityId: "s1:n",
  ref: (localId: string, part?: string) => `s1:n#${localId}${part ? `#${part}` : ""}`,
};

describe("steps 组件（要点卡片）", () => {
  it("声明 steps 能力并给出尺寸", () => {
    const recipe = stepsRecipe();
    expect(recipe.implements).toContain("visual.steps");
    const size = recipe.measure!({ title: "要点", items: ["甲", "乙"] })!;
    expect(size.width).toBeGreaterThan(0);
    expect(size.height).toBeGreaterThan(0);
  });

  it("parts 按条目声明淡入", () => {
    const parts = stepsRecipe().parts?.({ items: ["甲", "乙"] }) ?? [];
    expect(parts).toEqual([
      { name: "item-0", enter: "fade" },
      { name: "item-1", enter: "fade" },
    ]);
  });

  it("字号走文本 token", () => {
    const node = stepsRecipe().expand({ title: "要点", items: ["甲"] }, ctx);
    const styles: unknown[] = [];
    const walk = (n: typeof node): void => {
      if (n.kind === "leaf" && n.shape.kind === "text") styles.push(n.shape.style);
      else if (n.kind === "group") n.children.forEach(walk);
      else if (n.kind === "transform") walk(n.child);
    };
    walk(node);
    expect(styles).toEqual([
      { token: "text.title", weight: "bold" },
      { token: "text.body" },
    ]);
  });

  it("单行时换行宽度不影响结果", () => {
    const props = { title: "要点", items: ["甲", "乙"] };
    const recipe = stepsRecipe();
    expect(recipe.expand(props, { ...ctx, maxWidth: 2000 })).toEqual(recipe.expand(props, ctx));
    expect(recipe.measure!(props, { maxWidth: 2000 })).toEqual(recipe.measure!(props));
  });

  it("长条目折行，符号只在第一行", () => {
    const item = "C将条件绝对表述为“只有检察院一并提起再审抗诉”，且“一并”并非法定必要形式，故错误";
    const recipe = stepsRecipe();
    const maxWidth = 500;
    const size = recipe.measure!({ items: [item] }, { maxWidth })!;
    expect(size.width).toBeLessThanOrEqual(maxWidth);
    const node = recipe.expand({ items: [item] }, { ...ctx, maxWidth });
    if (node.kind !== "group") throw new Error("应为 group");
    const itemNode = node.children[0]!;
    if (itemNode.kind !== "transform" || itemNode.child.kind !== "group") throw new Error("折行条目应为编组");
    const lines = itemNode.child.children.map((c) =>
      c.kind === "transform" && c.child.kind === "leaf" && c.child.shape.kind === "text" ? { dx: c.matrix.e, text: c.child.shape.runs[0]!.text } : { dx: -1, text: "" }
    );
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0]!.text.startsWith("• ")).toBe(true);
    expect(lines.slice(1).every((l) => !l.text.startsWith("•") && l.dx > 0)).toBe(true);
    expect(lines.map((l) => l.text).join("").replace(/^• /, "")).toBe(item);
  });

  it("expand 产出标题加文本叶子", () => {
    const recipe = stepsRecipe();
    const node = recipe.expand({ title: "要点", items: ["甲", "乙"] }, ctx);
    expect(node.kind).toBe("group");
    if (node.kind === "group") {
      // 标题 1 + 条目 2（条目套 transform）
      expect(node.children.length).toBe(3);
    }
  });
});
