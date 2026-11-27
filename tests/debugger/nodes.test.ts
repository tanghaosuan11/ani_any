import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
import { ancestorsOf, filterNodes, flattenNodes, nodeId } from "@aniany/debug-core";
import { pickBox, type OverlayBox } from "@aniany/debug-core";

const leaf = (id: string | undefined, kind: "text" | "rect" = "text"): KernelNode =>
  ({
    kind: "leaf",
    ...(id ? { id } : {}),
    shape: kind === "text" ? { kind: "text", runs: [{ text: "x" }] } : { kind: "rect", size: { width: 1, height: 1 } },
    paint: [],
  }) as KernelNode;

const tree: KernelNode[] = [
  {
    kind: "group",
    id: "g1",
    children: [
      leaf("a"),
      { kind: "group", children: [leaf(undefined), leaf("b")] } as KernelNode,
    ],
  } as KernelNode,
];

describe("内核树扁平化", () => {
  it("保留路径与深度", () => {
    const entries = flattenNodes(tree);
    expect(entries.map((entry) => entry.path)).toEqual(["0", "0.0", "0.1", "0.1.0", "0.1.1"]);
    expect(entries.map((entry) => entry.depth)).toEqual([0, 1, 1, 2, 2]);
  });

  it("parent 取最近的具名组", () => {
    const entries = flattenNodes(tree);
    expect(entries.find((entry) => nodeId(entry.node) === "b")?.parentId).toBe("g1");
  });

  it("祖先链按深度升序", () => {
    const entries = flattenNodes(tree);
    const target = entries.find((entry) => nodeId(entry.node) === "b")!;
    expect(ancestorsOf(entries, target.path).map((entry) => nodeId(entry.node) ?? entry.path)).toEqual(["g1", "0.1"]);
  });
});

const box = (id: string, x: number, y: number, width: number, height: number): OverlayBox => ({
  id,
  kind: "rect",
  x,
  y,
  width,
  height,
  opacity: 1,
});

describe("画布命中", () => {
  it("命中最小的具名框", () => {
    const boxes = [box("outer", 0, 0, 100, 100), box("inner", 10, 10, 20, 20)];
    expect(pickBox(boxes, { x: 15, y: 15 })?.id).toBe("inner");
    expect(pickBox(boxes, { x: 80, y: 80 })?.id).toBe("outer");
  });

  it("跳过没有 id 的匿名框", () => {
    const boxes = [box("outer", 0, 0, 100, 100), box("", 10, 10, 20, 20)];
    expect(pickBox(boxes, { x: 15, y: 15 })?.id).toBe("outer");
  });

  it("空白处返回 undefined", () => {
    expect(pickBox([box("outer", 0, 0, 10, 10)], { x: 50, y: 50 })).toBeUndefined();
  });
});

describe("节点表过滤", () => {
  const entries = flattenNodes(tree);
  const none = new Set<string>();

  it("默认隐藏 transform 包装", () => {
    const withTransform = flattenNodes([
      { kind: "transform", matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, child: leaf("a") } as KernelNode,
    ]);
    expect(filterNodes(withTransform, {}, none, none)).toHaveLength(1);
    expect(filterNodes(withTransform, { transforms: true }, none, none)).toHaveLength(2);
  });

  it("只看有 id 时去掉匿名节点", () => {
    expect(filterNodes(entries, {}, none, none)).toHaveLength(5);
    expect(filterNodes(entries, { onlyId: true }, none, none).map((entry) => nodeId(entry.node))).toEqual(["g1", "a", "b"]);
  });

  it("折叠父节点后隐藏其后代", () => {
    const visible = filterNodes(entries, { transforms: true }, new Set(["0"]), none);
    expect(visible.map((entry) => entry.path)).toEqual(["0"]);
  });

  it("搜索忽略折叠，但保持 transform 过滤", () => {
    const found = filterNodes(entries, { query: "b" }, new Set(["0"]), none);
    expect(found.map((entry) => nodeId(entry.node))).toEqual(["b"]);
  });

  it("只看可见时按 opacity 集合过滤", () => {
    const visible = filterNodes(entries, { onlyVisible: true }, none, new Set(["a"]));
    expect(visible.map((entry) => nodeId(entry.node))).toEqual(["a"]);
  });
});
