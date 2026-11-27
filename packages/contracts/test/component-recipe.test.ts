import { describe, expect, it } from "vitest";
import { z } from "zod";
import { KernelNodeSchema, type ComponentRecipe, type RecipeContext } from "../src/index";

function ctx(entityId = "e1"): RecipeContext {
  return {
    entityId,
    ref: (localId, part) => `${entityId}/${localId}${part ? `#${part}` : ""}`,
  };
}

/** 公式组件配方：props.latex → 一个 image 内核节点（真实链路里 latex 已编译成 SVG 资产）。 */
const equationRecipe: ComponentRecipe = {
  type: "equation",
  version: "1",
  propsSchema: z.object({ latex: z.string() }),
  measurementCapability: "measure.text",
  rendererCapabilities: ["renderer.web"],
  semanticCategory: "math",
  implements: ["visual.equation.transform"],
  expand(props, c) {
    const { latex } = props as { latex: string };
    return {
      kind: "leaf",
      id: c.ref("root"),
      shape: { kind: "image", assetRef: `formula:${latex}` },
      paint: [{ kind: "fill", token: "text.primary" }],
    };
  },
  anchors: () => [{ side: "left" }, { side: "right" }],
};

/** 连线组件配方：from/to 是锚点引用，展开成一条 path（真实链路里是 layout 路由后的折线）。 */
const connectorRecipe: ComponentRecipe = {
  type: "connector",
  version: "1",
  propsSchema: z.object({ from: z.string(), to: z.string() }),
  measurementCapability: "none",
  rendererCapabilities: ["renderer.web"],
  semanticCategory: "relation",
  implements: ["visual.connector"],
  expand(_props, c) {
    return {
      kind: "leaf",
      id: c.ref("root"),
      shape: { kind: "path", d: "M0 0 L10 10" },
      paint: [{ kind: "stroke", token: "line.primary", width: 2 }],
    };
  },
  references: (props) => {
    const { from, to } = props as { from: string; to: string };
    return [{ nodeId: from }, { nodeId: to }];
  },
};

describe("组件配方（ComponentRecipe）", () => {
  it("equation 展开成 image 节点", () => {
    const node = equationRecipe.expand({ latex: "2x+3=7" }, ctx());
    expect(node.kind).toBe("leaf");
    expect(KernelNodeSchema.safeParse(node).success).toBe(true);
    expect((node as { shape: { assetRef: string } }).shape.assetRef).toBe("formula:2x+3=7");
  });

  it("equation 暴露左右锚点", () => {
    expect(equationRecipe.anchors?.({})).toEqual([{ side: "left" }, { side: "right" }]);
  });

  it("connector 声明 from/to 锚点", () => {
    expect(connectorRecipe.references?.({ from: "a", to: "b" })).toEqual([{ nodeId: "a" }, { nodeId: "b" }]);
  });
});
