import { describe, expect, it } from "vitest";
import { KernelNodeSchema, type KernelNode, type SceneDocument } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { expandScene } from "../src/index";

const document: SceneDocument = {
  schemaVersion: "2.0",
  id: "doc",
  language: "zh",
  theme: { id: "classroom" },
  assets: [],
  scenes: [
    {
      id: "s1",
      layout: { template: "stack" },
      nodes: [
        { id: "n1", componentType: "equation", props: { latex: "2x+3=7" } },
        { id: "n2", componentType: "text", props: { text: "移项" } },
      ],
      beats: [],
    },
  ],
};

const recipes = [
  textRecipe("equation", { implements: ["visual.equation.transform"] }),
  textRecipe("text", { implements: ["visual.text"] }),
];

/** root group → scene group（`scene:s1`）→ 节点。 */
function sceneGroup(tree: KernelNode): KernelNode {
  if (tree.kind !== "group") throw new Error("root 不是 group");
  return tree.children[0]!;
}

function sceneChildren(tree: KernelNode): KernelNode[] {
  const g = sceneGroup(tree);
  return g.kind === "group" ? g.children : [];
}

describe("expandScene 展开语义组件成内核（按场景分组）", () => {
  it("root group 生成 scene 命名空间", () => {
    const placements = new Map([
      ["n1", { id: "n1", x: 100, y: 40, width: 120, height: 30 }],
      ["n2", { id: "n2", x: 120, y: 90, width: 80, height: 30 }],
    ]);
    const tree = expandScene({ document, recipes, placements });
    expect(KernelNodeSchema.safeParse(tree).success).toBe(true);
    const g = sceneGroup(tree);
    expect(g.kind === "group" && g.id).toBe("scene:s1");
    expect(sceneChildren(tree)).toHaveLength(2);
  });

  it("偏移节点套 transform，id 带命名空间", () => {
    const placements = new Map([["n1", { id: "n1", x: 100, y: 40, width: 120, height: 30 }]]);
    const tree = expandScene({ document, recipes, placements });
    const first = sceneChildren(tree)[0]!;
    expect(first.kind).toBe("transform");
    if (first.kind === "transform") {
      expect(first.matrix.e).toBe(100);
      expect(first.matrix.f).toBe(40);
      expect(first.child.kind === "leaf" && first.child.id).toBe("s1:n1");
    }
  });

  it("零偏移节点不套 transform", () => {
    const singleNode: SceneDocument = {
      ...document,
      scenes: [{ ...document.scenes[0]!, nodes: [{ id: "n2", componentType: "text", props: { text: "移项" } }] }],
    };
    const placements = new Map([["n2", { id: "n2", x: 0, y: 0, width: 80, height: 30 }]]);
    const tree = expandScene({ document: singleNode, recipes, placements });
    const first = sceneChildren(tree)[0]!;
    expect(first.kind).toBe("leaf");
    expect(first.kind === "leaf" && first.id).toBe("s1:n2");
  });

  it("未知组件被跳过（validate 阶段负责报错）", () => {
    const docWithUnknown: SceneDocument = {
      ...document,
      scenes: [{ ...document.scenes[0]!, nodes: [{ id: "nX", componentType: "ghost", props: {} }] }],
    };
    const tree = expandScene({ document: docWithUnknown, recipes, placements: new Map() });
    expect(sceneChildren(tree)).toHaveLength(0);
  });

  it("placement.scale 产出缩放矩阵", () => {
    const placements = new Map([["n1", { id: "n1", x: 100, y: 40, width: 240, height: 60, scale: 2 }]]);
    const tree = expandScene({ document, recipes, placements });
    const first = sceneChildren(tree)[0]!;
    expect(first.kind).toBe("transform");
    if (first.kind === "transform") {
      expect(first.matrix).toMatchObject({ a: 2, d: 2, e: 100, f: 40 });
    }
  });
});

describe("expand 不再做标题视觉特判", () => {
  it("region=title 只影响布局分区", () => {
    const doc: SceneDocument = {
      schemaVersion: "2.0",
      id: "doc",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [
        {
          id: "s1",
          layout: { template: "lecture" },
          nodes: [{ id: "t", componentType: "text", props: { text: "移项" }, layoutIntent: { region: "title" } }],
          beats: [],
        },
      ],
    };
    const placements = new Map([["t", { id: "t", x: 100, y: 40, width: 120, height: 44 }]]);
    const tree = expandScene({ document: doc, recipes, placements });
    const json = JSON.stringify(tree);
    expect(json).toContain("移项");
    expect(json).not.toContain("#divider");
  });
});
