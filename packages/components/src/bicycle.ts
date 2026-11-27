import type { DiagramGraph, DiagramSpec, Diagnostic, KernelNode, SymbolLibrary, Vec2 } from "@aniany/contracts";
import { solveGraph } from "@aniany/figures";
import { diagramEditor, diagramRecipe, type DiagramRecipeOptions } from "./diagram";
import { graphToDiagramSpec } from "./graph";
import { mechanicsSymbols } from "./mechanics";
import { circle, fillNode, strokeNode } from "./symbol-helpers";

/**
 * 单车示意图（参数化模板 + 符号库）。
 *
 * 骨架用 connector（车架杆）连接 bikeJoint（车架节点）与轮毂；
 * 轮子/曲柄用 pivot=0 的符号，可被 rotate 轨道绕各自中心驱动。
 */

const WHEEL_RADIUS = 28;

export const bicycleSymbols: SymbolLibrary = {
  ...mechanicsSymbols,

  bikeWheel: {
    id: "bikeWheel",
    bounds: { x: -WHEEL_RADIUS, y: -WHEEL_RADIUS, width: WHEEL_RADIUS * 2, height: WHEEL_RADIUS * 2 },
    pins: { hub: { x: 0, y: 0 } },
    pivot: { x: 0, y: 0 },
    draw: () => {
      const spokes: KernelNode[] = [];
      for (let deg = 0; deg < 180; deg += 22.5) {
        const rad = (deg * Math.PI) / 180;
        const x = Math.cos(rad) * (WHEEL_RADIUS - 4);
        const y = Math.sin(rad) * (WHEEL_RADIUS - 4);
        spokes.push(strokeNode(`M${-x} ${-y} L${x} ${y}`, "line.primary", 1.5));
      }
      return [strokeNode(circle(WHEEL_RADIUS), "line.strong", 3), ...spokes, fillNode(circle(3))];
    },
  },

  bikeJoint: {
    id: "bikeJoint",
    bounds: { x: -5, y: -5, width: 10, height: 10 },
    pins: { n: { x: 0, y: 0 } },
    draw: () => [fillNode(circle(4))],
  },

  saddle: {
    id: "saddle",
    bounds: { x: -16, y: -6, width: 32, height: 12 },
    pins: { n: { x: 0, y: 0 } },
    draw: () => [fillNode("M-16 0 H16 L12 -6 H-10 Z", "fill.soft"), strokeNode("M-16 0 H16 L12 -6 H-10 Z")],
  },

  handlebar: {
    id: "handlebar",
    bounds: { x: -18, y: -14, width: 36, height: 16 },
    pins: { n: { x: 0, y: 0 } },
    draw: () => [
      strokeNode("M-16 0 H16"),
      strokeNode("M-16 0 L-20 -10"),
      strokeNode("M16 0 L20 -10"),
      strokeNode("M0 0 V-8"),
    ],
  },

  crank: {
    id: "crank",
    bounds: { x: -24, y: -8, width: 48, height: 16 },
    pins: { n: { x: 0, y: 0 } },
    pivot: { x: 0, y: 0 },
    draw: () => [
      strokeNode("M-20 0 H20", "line.strong", 3),
      fillNode("M-24 -4 H-16 V4 H-24 Z", "line.strong"),
      fillNode("M16 -4 H24 V4 H16 Z", "line.strong"),
      fillNode(circle(3)),
    ],
  },
};

export interface BicycleDiagramOptions {
  width?: number;
  height?: number;
  wheelRadius?: number;
  wheelbase?: number;
  groundY?: number;
}

interface BicycleLayout {
  width: number;
  height: number;
  radius: number;
  wheelbase: number;
  groundY: number;
  rear: Vec2;
  front: Vec2;
  bottom: Vec2;
  seat: Vec2;
  head: Vec2;
}

function bicycleLayout(options: BicycleDiagramOptions): BicycleLayout {
  const width = options.width ?? 440;
  const height = options.height ?? 280;
  const radius = options.wheelRadius ?? WHEEL_RADIUS;
  const wheelbase = options.wheelbase ?? 230;
  const groundY = options.groundY ?? height * 0.82;

  const rear = { x: width / 2 - wheelbase / 2, y: groundY - radius };
  const front = { x: width / 2 + wheelbase / 2, y: groundY - radius };
  const bottom = { x: rear.x + wheelbase * 0.42, y: groundY - 34 };
  const seat = { x: rear.x + wheelbase * 0.28, y: groundY - 138 };
  const head = { x: front.x - wheelbase * 0.15, y: groundY - 142 };
  return { width, height, radius, wheelbase, groundY, rear, front, bottom, seat, head };
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * 单车的「组合」版本：parts + 车架连杆距离约束 + 关节重合 + 锚点。
 *
 * 前轮初值偏离目标（90% 轴距 + 抬高），由求解器把闭合车架拉回一致姿态。
 * 拓扑仍然是人写的（谁连谁），求解器只负责几何一致。
 */
export function bicycleGraph(options: BicycleDiagramOptions = {}): DiagramGraph {
  const l = bicycleLayout(options);
  const scale = l.radius / WHEEL_RADIUS;
  const frontInitial = { x: l.front.x - l.wheelbase * 0.08, y: l.front.y + 10 };

  return {
    canvas: { width: l.width, height: l.height },
    parts: [
      { id: "ground", ref: "ground", at: { x: l.width / 2, y: l.groundY } },
      { id: "rear", ref: "bikeWheel", at: l.rear, scale },
      { id: "front", ref: "bikeWheel", at: frontInitial, scale },
      { id: "bb", ref: "bikeJoint", at: l.bottom },
      { id: "seatJoint", ref: "bikeJoint", at: l.seat },
      { id: "headJoint", ref: "bikeJoint", at: l.head },
      { id: "saddle", ref: "saddle", at: { x: l.seat.x, y: l.seat.y - 8 } },
      { id: "handlebar", ref: "handlebar", at: { x: l.head.x, y: l.head.y - 10 } },
      { id: "crank", ref: "crank", at: l.bottom },
    ],
    constraints: [
      { id: "anchor-rear", kind: "anchor", a: { part: "rear", pin: "hub" }, at: l.rear },
      { id: "anchor-ground", kind: "anchor", a: { part: "ground", pin: "contact" }, at: { x: l.width / 2, y: l.groundY } },
      { id: "wheelbase", kind: "distance", a: { part: "rear", pin: "hub" }, b: { part: "front", pin: "hub" }, length: l.wheelbase },
      {
        id: "seatstay",
        kind: "distance",
        a: { part: "rear", pin: "hub" },
        b: { part: "seatJoint", pin: "n" },
        length: dist(l.rear, l.seat),
        render: { route: "straight" },
      },
      {
        id: "chainstay",
        kind: "distance",
        a: { part: "rear", pin: "hub" },
        b: { part: "bb", pin: "n" },
        length: dist(l.rear, l.bottom),
        render: { route: "straight" },
      },
      {
        id: "seattube",
        kind: "distance",
        a: { part: "bb", pin: "n" },
        b: { part: "seatJoint", pin: "n" },
        length: dist(l.bottom, l.seat),
        render: { route: "straight" },
      },
      {
        id: "toptube",
        kind: "distance",
        a: { part: "seatJoint", pin: "n" },
        b: { part: "headJoint", pin: "n" },
        length: dist(l.seat, l.head),
        render: { route: "straight" },
      },
      {
        id: "downtube",
        kind: "distance",
        a: { part: "bb", pin: "n" },
        b: { part: "headJoint", pin: "n" },
        length: dist(l.bottom, l.head),
        render: { route: "straight" },
      },
      {
        id: "fork",
        kind: "distance",
        a: { part: "headJoint", pin: "n" },
        b: { part: "front", pin: "hub" },
        length: dist(l.head, l.front),
        render: { route: "straight" },
      },
      { id: "attach-saddle", kind: "coincident", a: { part: "saddle", pin: "n" }, b: { part: "seatJoint", pin: "n" } },
      { id: "attach-handlebar", kind: "coincident", a: { part: "handlebar", pin: "n" }, b: { part: "headJoint", pin: "n" } },
      { id: "attach-crank", kind: "coincident", a: { part: "crank", pin: "n" }, b: { part: "bb", pin: "n" } },
    ],
    connectors: [
      {
        id: "chain",
        from: { ref: "bb", pin: "n" },
        to: { ref: "rear", pin: "hub" },
        route: "straight",
        style: { stroke: "line.primary", width: 1.5, dash: [5, 3] },
      },
    ],
  };
}

export function bicycleDiagram(options: BicycleDiagramOptions = {}): DiagramSpec {
  const graph = bicycleGraph(options);
  const solved = solveGraph(graph, bicycleSymbols, { iterations: 220, tolerance: 0.02 });
  const l = bicycleLayout(options);
  const rear = solved.parts.find((p) => p.id === "rear")?.at ?? l.rear;
  const front = solved.parts.find((p) => p.id === "front")?.at ?? l.front;

  return graphToDiagramSpec(graph, solved.parts, {
    canvas: graph.canvas,
    labels: [
      { id: "lb-rear", at: { x: rear.x - 8, y: rear.y + l.radius + 18 }, text: "后轮" },
      { id: "lb-front", at: { x: front.x - 8, y: front.y + l.radius + 18 }, text: "前轮" },
    ],
  });
}

export function validateBicycle(spec: DiagramSpec, _library: SymbolLibrary): Diagnostic[] {
  const issues: Diagnostic[] = [];
  const wheels = spec.symbols.filter((s) => s.ref === "bikeWheel");
  if (wheels.length < 2) {
    issues.push({
      code: "BICYCLE_MISSING_WHEELS",
      severity: "error",
      message: "单车示意图至少需要两个车轮（bikeWheel）",
    });
  }
  for (const wheel of wheels) {
    if (wheel.scale !== undefined && wheel.scale <= 0) {
      issues.push({
        code: "BICYCLE_INVALID_WHEEL",
        severity: "error",
        message: `车轮 ${wheel.id} 的半径必须为正`,
        targetRef: wheel.id,
      });
    }
  }
  return issues;
}

const bicycleEditorSpec: DiagramSpec = {
  canvas: { width: 440, height: 280 },
  symbols: [
    { id: "ground", ref: "ground", at: { x: 220, y: 230 } },
    { id: "rear", ref: "bikeWheel", at: { x: 105, y: 202 } },
    { id: "front", ref: "bikeWheel", at: { x: 335, y: 202 } },
    { id: "bb", ref: "bikeJoint", at: { x: 202, y: 196 } },
    { id: "seatJoint", ref: "bikeJoint", at: { x: 169, y: 92 } },
    { id: "headJoint", ref: "bikeJoint", at: { x: 300, y: 88 } },
    { id: "saddle", ref: "saddle", at: { x: 169, y: 84 } },
    { id: "handlebar", ref: "handlebar", at: { x: 300, y: 78 } },
    { id: "crank", ref: "crank", at: { x: 202, y: 196 } },
  ],
  connectors: [
    { id: "seatstay", from: { ref: "rear", pin: "hub" }, to: { ref: "seatJoint", pin: "n" }, route: "straight" },
    { id: "chainstay", from: { ref: "rear", pin: "hub" }, to: { ref: "bb", pin: "n" }, route: "straight" },
    { id: "seattube", from: { ref: "bb", pin: "n" }, to: { ref: "seatJoint", pin: "n" }, route: "straight" },
    { id: "toptube", from: { ref: "seatJoint", pin: "n" }, to: { ref: "headJoint", pin: "n" }, route: "straight" },
    { id: "downtube", from: { ref: "bb", pin: "n" }, to: { ref: "headJoint", pin: "n" }, route: "straight" },
    { id: "fork", from: { ref: "headJoint", pin: "n" }, to: { ref: "front", pin: "hub" }, route: "straight" },
    {
      id: "chain",
      from: { ref: "bb", pin: "n" },
      to: { ref: "rear", pin: "hub" },
      route: "straight",
      style: { stroke: "line.primary", width: 1.5, dash: [5, 3] },
    },
  ],
  labels: [
    { id: "lb-rear", at: { x: 97, y: 248 }, text: "Rear" },
    { id: "lb-front", at: { x: 327, y: 248 }, text: "Front" },
  ],
};

export const bicycleEditor = diagramEditor(bicycleEditorSpec, "editor.bicycle.title");

export function bicycleRecipe(options: Omit<DiagramRecipeOptions, "library" | "validate"> = {}) {
  return diagramRecipe({
    type: options.type ?? "diagram",
    implements: options.implements ?? ["visual.diagram.bicycle"],
    library: bicycleSymbols,
    validate: validateBicycle,
    editor: bicycleEditor,
  });
}
