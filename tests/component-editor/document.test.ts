import { describe, expect, it } from "vitest";
import type { SceneDocument } from "@aniany/contracts";
import { documentNode, documentNodes, patchNodeProps } from "../../apps/component-editor/src/document";

const document: SceneDocument = {
  schemaVersion: "2.0",
  id: "doc",
  language: "zh",
  theme: { id: "classroom" },
  assets: [],
  scenes: [
    {
      id: "s1",
      layout: { template: "center" },
      nodes: [
        { id: "n1", componentType: "text", props: { text: "a" } },
        { id: "n2", componentType: "steps", props: { title: "旧标题" } },
      ],
      beats: [{ id: "b1", narration: { text: "两节点" } }],
    },
  ],
};

describe("文档节点写回", () => {
  it("列出场景节点", () => {
    expect(documentNodes(document).map((node) => node.nodeId)).toEqual(["n1", "n2"]);
  });

  it("只改目标节点 props", () => {
    const next = patchNodeProps(document, "n2", { title: "新标题" });
    expect(next.scenes[0]!.nodes[1]!.props).toEqual({ title: "新标题" });
    expect(next.scenes[0]!.nodes[0]!.props).toEqual({ text: "a" });
    expect(next).not.toBe(document);
  });

  it("不改原文档", () => {
    patchNodeProps(document, "n1", { text: "改过" });
    expect(documentNode(document, "n1")?.props).toEqual({ text: "a" });
  });

  it("节点不存在时抛错", () => {
    expect(() => patchNodeProps(document, "missing", {})).toThrow(/missing/);
  });
});
