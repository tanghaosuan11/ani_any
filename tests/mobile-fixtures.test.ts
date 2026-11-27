import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
import { decodePlayable } from "@aniany/runtime";
import { formulasPlayable } from "../apps/player-mobile/src/fixtures/formulas";
import { HISTORY_CASES } from "../apps/player-mobile/src/fixtures/history";
import { lessonPlayable } from "../apps/player-mobile/src/fixtures/lesson";
import { probePlayable } from "../apps/player-mobile/src/fixtures/probe";

/**
 * 移动端切片的 fixture 是 `pnpm mobile:probe` 生成的产物。以下三点需要保持：
 * 1) 提交进仓库的字符串仍能被运行时解码（schema 没漂）；
 * 2) 探针覆盖它要验证的四件事（公式是 path、draw 补间、0.5 的组、中英混排）；
 * 3) 真实编译产物不再需要 shape.image（公式已经全部压平成 path）。
 */

function walk(node: KernelNode, visit: (node: KernelNode) => void): void {
  visit(node);
  if (node.kind === "transform") walk(node.child, visit);
  else if (node.kind === "group") for (const child of node.children) walk(child, visit);
}

function shapes(playable: string) {
  const doc = decodePlayable(playable);
  const leaves: Array<KernelNode & { kind: "leaf" }> = [];
  walk(doc.scene.root, (node) => {
    if (node.kind === "leaf") leaves.push(node);
  });
  return { doc, leaves };
}

describe("移动端切片 fixture", () => {
  it("探针公式全部是 path", () => {
    const { leaves } = shapes(probePlayable);
    const formula = leaves.filter((leaf) => leaf.id?.startsWith("probe:f:"));
    expect(formula.length).toBeGreaterThan(0);
    for (const leaf of formula) {
      expect(leaf.shape.kind).toBe("path");
      // d === "" 是 MathJax 的隐形字符（压平成功、不画东西），也是合法结果。
      if (leaf.shape.kind === "path") expect(typeof leaf.shape.d).toBe("string");
    }
    expect(formula.filter((leaf) => leaf.shape.kind === "path" && leaf.shape.d.length > 0).length).toBeGreaterThan(0);
    // 整个探针里不该出现 image 叶子。
    expect(leaves.filter((leaf) => leaf.shape.kind === "image")).toEqual([]);
  });

  it("探针含 draw 0/0.5/1 与 0.5 组", () => {
    const { doc } = shapes(probePlayable);
    const tweens = doc.timeline.filter((entry) => entry.kind === "tween");
    const draws = tweens
      .filter((entry) => entry.kind === "tween" && entry.property === "draw")
      .sort((a, b) => (a.kind === "tween" && b.kind === "tween" ? a.nodeId.localeCompare(b.nodeId) : 0));
    expect(draws).toHaveLength(3);
    const values = draws.map((entry) => (entry.kind === "tween" ? entry.keyframes[0]!.value : undefined));
    expect(values).toEqual([0, 0.5, 1]);

    let half: KernelNode | undefined;
    walk(doc.scene.root, (node) => {
      if (node.kind === "group" && node.id === "probe:alpha:half") half = node;
    });
    expect(half).toMatchObject({ kind: "group", opacity: 0.5 });
  });

  it("探针有三行中英混排", () => {
    const { leaves } = shapes(probePlayable);
    const text = leaves.filter((leaf) => leaf.id?.startsWith("probe:t:"));
    expect(text).toHaveLength(3);
    const line = text[2]!;
    expect(line.shape.kind).toBe("text");
    if (line.shape.kind === "text") expect(line.shape.runs[0]!.text).toContain("Latin");
  });

  it("板书公式走 path，不再要 image", () => {
    const { doc, leaves } = shapes(lessonPlayable);
    expect(leaves.some((leaf) => leaf.shape.kind === "path")).toBe(true);
    expect(leaves.some((leaf) => leaf.shape.kind === "image")).toBe(false);
    expect(doc.requires ?? []).toContain("shape.path");
    expect(doc.requires ?? []).not.toContain("shape.image");
  });
});

describe("移动端切片：公式语法覆盖 fixture", () => {
  it("公式覆盖页 path 与兜底行都存在", () => {
    const { leaves } = shapes(formulasPlayable);
    expect(leaves.length).toBeGreaterThan(20);
    // 中文文本 / boxed / cancel / color 这几行会退回 image（Skia 用 SVG 兜底渲染）。
    expect(leaves.some((leaf) => leaf.shape.kind === "image")).toBe(true);
    expect(leaves.filter((leaf) => leaf.shape.kind === "path").length).toBeGreaterThan(20);
    // 兜底项必须自带描边颜色，否则 SVG 的默认 stroke:none 会把它画没（\boxed / \cancel 的已知问题）。
    const images = leaves.filter((leaf) => leaf.shape.kind === "image");
    expect(images.every((leaf) => leaf.shape.kind === "image" && leaf.shape.assetRef.includes("<svg"))).toBe(true);
  });

  it("框与取消线补了 currentColor", () => {
    const { leaves } = shapes(formulasPlayable);
    const boxed = leaves.find((leaf) => leaf.shape.kind === "image" && leaf.shape.assetRef.includes('stroke-width="67"'));
    expect(boxed).toBeDefined();
    if (boxed?.shape.kind === "image") {
      expect(boxed.shape.assetRef).toContain('stroke="currentColor"');
    }
  });
});

describe("移动端切片：历史课件", () => {
  it("四节历史课件都能解码", () => {
    expect(HISTORY_CASES).toHaveLength(4);
    for (const item of HISTORY_CASES) {
      const doc = decodePlayable(item.playable);
      expect(doc.duration).toBeGreaterThan(0);
      expect(doc.scene.root).toBeDefined();
    }
  });

  it("确实覆盖了渐变与阴影", () => {
    const kinds = new Set<string>();
    for (const item of HISTORY_CASES) {
      for (const leaf of shapes(item.playable).leaves) {
        for (const paint of leaf.paint) kinds.add(paint.kind);
      }
    }
    expect(kinds.has("gradient")).toBe(true);
    expect(kinds.has("shadow")).toBe(true);
  });
});
