import { describe, expect, it } from "vitest";
import type { DiagramSpec, KernelNode, RecipeContext } from "@aniany/contracts";
import { arrowHead, circuitDiagramRecipe, circuitSymbols, routePath, routePathAvoiding, tightenDiagramSpec, validateCircuit } from "../src/index";

const ctx: RecipeContext = {
  entityId: "s1:n1",
  ref: (localId, part) => (localId === "root" ? "s1:n1" : `s1:n1#${localId}${part ? `#${part}` : ""}`),
};

function findNode(node: KernelNode, id: string): KernelNode | undefined {
  if ((node.kind === "group" || node.kind === "leaf") && node.id === id) return node;
  if (node.kind === "group") {
    for (const child of node.children) {
      const hit = findNode(child, id);
      if (hit) return hit;
    }
  } else if (node.kind === "transform") {
    return findNode(node.child, id);
  }
  return undefined;
}

function circuitSpec(): DiagramSpec {
  return {
    canvas: { width: 400, height: 200 },
    symbols: [
      { id: "b1", ref: "battery", at: { x: 80, y: 100 } },
      { id: "r1", ref: "resistor", at: { x: 240, y: 100 } },
    ],
    connectors: [
      { id: "w1", from: { ref: "b1", pin: "a" }, to: { ref: "r1", pin: "a" }, route: "straight" },
      { id: "w2", from: { ref: "r1", pin: "b" }, to: { ref: "b1", pin: "b" }, route: "orthogonal" },
    ],
    labels: [{ id: "l1", at: { x: 220, y: 70 }, text: "R" }],
  };
}

describe("连线路由", () => {
  it("三种路由都是确定性 path", () => {
    expect(routePath({ x: 0, y: 0 }, { x: 100, y: 50 }, "straight")).toBe("M0 0 L100 50");
    expect(routePath({ x: 0, y: 0 }, { x: 100, y: 0 }, "orthogonal")).toBe("M0 0 L100 0");
    const ortho = routePath({ x: 0, y: 0 }, { x: 100, y: 50 }, "orthogonal");
    expect(ortho).toBe("M0 0 L50 0 L50 50 L100 50");
    const arc = routePath({ x: 0, y: 0 }, { x: 100, y: 0 }, "arc");
    expect(arc.startsWith("M0 0 Q")).toBe(true);
    // 确定性：同输入同输出。
    expect(routePath({ x: 0, y: 0 }, { x: 100, y: 50 }, "orthogonal")).toBe(ortho);
  });

  it("正交线遇符号上下绕行", () => {
    const obstacle = { x: 40, y: 30, width: 60, height: 30 };
    const routed = routePathAvoiding({ x: 100, y: 45 }, { x: 0, y: 45 }, "orthogonal", [obstacle], 0);
    expect(routed.detoured).toBe(true);
    expect(routed.d).toBe("M100 45 L100 12 L0 12 L0 45");
    expect(routed.start).toEqual({ x: 100, y: 12 });
    expect(routed.end).toEqual({ x: 0, y: 12 });

    const clear = routePathAvoiding({ x: 0, y: 0 }, { x: 0, y: 100 }, "orthogonal", [{ x: 40, y: 40, width: 20, height: 20 }]);
    expect(clear.detoured).toBeUndefined();
    expect(clear.d).toBe("M0 0 L0 100");

    // 非对齐：前两种 L 折线都穿符号，选择沿源 x 下行的 L。
    const lShaped = routePathAvoiding(
      { x: 100, y: 45 },
      { x: 0, y: 80 },
      "orthogonal",
      [{ x: 40, y: 30, width: 60, height: 30 }]
    );
    expect(lShaped.detoured).toBeUndefined();
    expect(lShaped.d).toBe("M100 45 L100 80 L0 80");
  });

  it("箭头是闭合三角 path", () => {
    const d = arrowHead({ x: 100, y: 0 }, { x: 0, y: 0 });
    expect(d.startsWith("M100 0 L")).toBe(true);
    expect(d.endsWith(" Z")).toBe(true);
  });
});

describe("diagram 展开", () => {
  it("部件 id 统一为 scene:node#part", () => {
    const recipe = circuitDiagramRecipe();
    const tree = recipe.expand(circuitSpec(), ctx);
    expect(tree.kind).toBe("group");
    if (tree.kind !== "group") throw new Error("root 不是 group");
    expect(tree.id).toBe("s1:n1");

    expect(findNode(tree, "s1:n1#b1")?.kind).toBe("group");
    expect(findNode(tree, "s1:n1#r1")?.kind).toBe("group");
    expect(findNode(tree, "s1:n1#w1")?.kind).toBe("leaf");
    expect(findNode(tree, "s1:n1#l1")?.kind).toBe("leaf");
    const label = findNode(tree, "s1:n1#l1");
    if (label?.kind === "leaf" && label.shape.kind === "text") {
      expect(label.shape.style?.token).toBe("text.label");
    }
  });

  it("连线端点按命名引脚解析", () => {
    const recipe = circuitDiagramRecipe();
    const tree = recipe.expand(circuitSpec(), ctx);
    const wire = findNode(tree, "s1:n1#w1");
    expect(wire?.kind).toBe("leaf");
    if (wire?.kind === "leaf" && wire.shape.kind === "path") {
      expect(wire.shape.d).toBe("M50 100 L200 100");
    }
  });

  it("回线穿过符号时自动绕行（不穿过电池/电阻）", () => {
    const tree = circuitDiagramRecipe().expand(circuitSpec(), ctx);
    const wire = findNode(tree, "s1:n1#w2");
    expect(wire?.kind).toBe("leaf");
    if (wire?.kind === "leaf" && wire.shape.kind === "path") {
      expect(wire.shape.d).toBe("M280 100 L280 66 L110 66 L110 100");
    }
  });

  it("箭头独立成 leaf，导线不带 fill", () => {
    const spec = circuitSpec();
    spec.connectors = [
      {
        id: "w1",
        from: { ref: "b1", pin: "a" },
        to: { ref: "r1", pin: "a" },
        route: "orthogonal",
        arrow: "both",
      },
    ];
    const tree = circuitDiagramRecipe().expand(spec, ctx);
    const wire = findNode(tree, "s1:n1#w1");
    expect(wire?.kind).toBe("leaf");
    if (wire?.kind === "leaf") {
      expect(wire.paint.some((p) => p.kind === "fill")).toBe(false);
    }
    const leaves = (node: KernelNode): KernelNode[] =>
      node.kind === "leaf" ? [node] : node.kind === "transform" ? leaves(node.child) : node.children.flatMap(leaves);
    const arrowLeaves = leaves(tree).filter(
      (child) => child.kind === "leaf" && child.shape.kind === "path" && child.paint.some((p) => p.kind === "fill")
    );
    expect(arrowLeaves.length).toBeGreaterThanOrEqual(2);
  });

  it("没有显式 parts 时按结构生成符号/连线/标注", () => {
    const spec = circuitSpec();
    const recipe = circuitDiagramRecipe();
    const parts = recipe.parts?.(spec) ?? [];
    expect(parts.map((part) => part.name)).toEqual(["b1", "r1", "w1", "w2", "l1"]);
    expect(parts.find((part) => part.name === "b1")?.enter).toBe("pop");
    expect(parts.find((part) => part.name === "w1")?.dependsOn).toEqual(["b1", "r1"]);
    const root = recipe.expand(spec, ctx);
    expect(findNode(root, "s1:n1#b1")).toBeDefined();
    expect(findNode(root, "s1:n1#w1")).toBeDefined();
    expect(findNode(root, "s1:n1#l1")).toBeDefined();
  });

  it("measure 返回局部画布尺寸", () => {
    expect(circuitDiagramRecipe().measure?.(circuitSpec())).toEqual({ width: 400, height: 200 });
  });

  it("measure 覆盖画布外的标注", () => {
    const spec = circuitSpec();
    spec.labels = [{ id: "l1", at: { x: 390, y: 185 }, text: "电阻" }];
    const size = circuitDiagramRecipe().measure?.(spec)!;
    expect(size.width).toBeGreaterThan(400);
    expect(size.height).toBeGreaterThan(200);
  });

  it("收紧画布到墨迹并整体平移", () => {
    const spec: DiagramSpec = {
      canvas: { width: 400, height: 300 },
      symbols: [{ id: "b1", ref: "battery", at: { x: 200, y: 150 } }],
    };
    const tight = tightenDiagramSpec(spec, circuitSymbols, 10);
    expect(tight.canvas.width).toBeLessThan(400);
    expect(tight.canvas.height).toBeLessThan(300);
    expect(tight.symbols[0]!.at!.x).toBeGreaterThan(10);
    expect(tight.symbols[0]!.at!.y).toBeGreaterThan(10);
  });
});

describe("电路领域校验", () => {
  it("合法电路无短路", () => {
    expect(validateCircuit(circuitSpec(), circuitSymbols)).toEqual([]);
  });

  it("不存在的引脚 → 结构校验报错", () => {
    const spec = circuitSpec();
    spec.connectors![0]!.from.pin = "nope";
    const issues = circuitDiagramRecipe().validate?.(spec) ?? [];
    expect(issues.some((i) => i.code === "DIAGRAM_UNKNOWN_PIN")).toBe(true);
  });

  it("电池两极被导线直连 → 短路", () => {
    const spec: DiagramSpec = {
      canvas: { width: 200, height: 100 },
      symbols: [{ id: "b1", ref: "battery", at: { x: 100, y: 50 } }],
      connectors: [{ id: "w1", from: { ref: "b1", pin: "a" }, to: { ref: "b1", pin: "b" } }],
    };
    const issues = circuitDiagramRecipe().validate?.(spec) ?? [];
    expect(issues.some((i) => i.code === "DIAGRAM_SHORT_CIRCUIT")).toBe(true);
  });
});
