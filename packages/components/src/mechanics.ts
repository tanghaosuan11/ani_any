import type { DiagramSpec, Diagnostic, KernelNode, SymbolLibrary, Vec2 } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TEXT_TOKEN_SIZE, applyMatrix, measureText, placeMatrix } from "@aniany/core";
import { diagramEditor, diagramRecipe, type DiagramRecipeOptions } from "./diagram";
import { circle, fillNode, strokeNode } from "./symbol-helpers";

/**
 * 力学/受力示意图符号库（数据）+ 组图辅助函数。
 *
 * 坐标：屏幕 y 向下；角度为度；forceArrow 画在 +x 方向，用实例 rotate 定方向、scale 定大小。
 */

export const WHEEL_RADIUS = 18;

export const mechanicsSymbols: SymbolLibrary = {
  wheel: {
    id: "wheel",
    bounds: { x: -WHEEL_RADIUS, y: -WHEEL_RADIUS, width: WHEEL_RADIUS * 2, height: WHEEL_RADIUS * 2 },
    pins: { hub: { x: 0, y: 0 } },
    pivot: { x: 0, y: 0 },
    draw: () => {
      const spokes: KernelNode[] = [];
      for (let deg = 0; deg < 180; deg += 30) {
        const rad = (deg * Math.PI) / 180;
        const x = Math.cos(rad) * WHEEL_RADIUS;
        const y = Math.sin(rad) * WHEEL_RADIUS;
        spokes.push(strokeNode(`M${-x} ${-y} L${x} ${y}`, "line.primary", 1.5));
      }
      return [strokeNode(circle(WHEEL_RADIUS)), ...spokes, fillNode(circle(3))];
    },
  },

  ground: {
    id: "ground",
    bounds: { x: -120, y: -4, width: 240, height: 20 },
    pins: { contact: { x: 0, y: 0 } },
    draw: () => [
      strokeNode("M-120 0 H120"),
      strokeNode("M-100 0 L-110 8", "line.primary", 1.5),
      strokeNode("M-70 0 L-80 8", "line.primary", 1.5),
      strokeNode("M-40 0 L-50 8", "line.primary", 1.5),
      strokeNode("M-10 0 L-20 8", "line.primary", 1.5),
      strokeNode("M20 0 L10 8", "line.primary", 1.5),
      strokeNode("M50 0 L40 8", "line.primary", 1.5),
      strokeNode("M80 0 L70 8", "line.primary", 1.5),
      strokeNode("M110 0 L100 8", "line.primary", 1.5),
    ],
  },

  incline: {
    id: "incline",
    bounds: { x: -110, y: -4, width: 220, height: 20 },
    pins: { surface: { x: 0, y: 0 } },
    draw: () => [
      strokeNode("M-100 0 H100"),
      strokeNode("M-80 0 L-90 8", "line.primary", 1.5),
      strokeNode("M-40 0 L-50 8", "line.primary", 1.5),
      strokeNode("M0 0 L-10 8", "line.primary", 1.5),
      strokeNode("M40 0 L30 8", "line.primary", 1.5),
      strokeNode("M80 0 L70 8", "line.primary", 1.5),
    ],
  },

  forceArrow: {
    id: "forceArrow",
    // 单位箭头：长度 80，尾部在原点；scale 控制大小，rotate 控制方向。
    bounds: { x: 0, y: -6, width: 80, height: 12 },
    pins: { tail: { x: 0, y: 0 }, tip: { x: 80, y: 0 } },
    pivot: { x: 0, y: 0 },
    draw: () => [strokeNode("M0 0 H72", "accent.warn", 2), fillNode("M80 0 L69 -6 L69 6 Z", "accent.warn")],
  },

  block: {
    id: "block",
    bounds: { x: -20, y: -20, width: 40, height: 40 },
    pins: { center: { x: 0, y: 0 } },
    draw: () => [fillNode("M-20 -20 H20 V20 H-20 Z", "fill.soft"), strokeNode("M-20 -20 H20 V20 H-20 Z")],
  },
};

export interface MechanicsDiagramOptions {
  width?: number;
  height?: number;
  /** 受力物体（方块）；at 缺省在画布中央，rotate 用于与斜面贴合。 */
  block?: { id?: string; at?: { x: number; y: number }; size?: number; rotate?: number };
  wheel?: { id?: string; at: { x: number; y: number }; radius?: number };
  incline?: { angleDeg: number; at?: { x: number; y: number } };
  /** 省略则画水平地面。 */
  ground?: boolean;
  /** 力箭头：at 缺省从受力物体中心出发；label 会画在箭头尖端外。 */
  forces?: Array<{ id: string; at?: { x: number; y: number }; angle: number; magnitude?: number; label?: string }>;
  labels?: Array<{ id: string; at: { x: number; y: number }; text: string }>;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

type LabelPlacement = "above" | "below" | "left" | "right";

interface LabelRequest {
  id: string;
  text: string;
  tip: Vec2;
  preferred: LabelPlacement;
}

function intersects(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function symbolBoxes(symbols: DiagramSpec["symbols"], library: SymbolLibrary): Box[] {
  return symbols.flatMap((symbol) => {
    const def = library[symbol.ref];
    if (!def) return [];
    const matrix = placeMatrix(symbol.at, symbol.rotate ?? 0, symbol.scale ?? 1, symbol.pivot ?? def.pivot ?? { x: 0, y: 0 });
    const { x, y, width, height } = def.bounds;
    const corners = [
      { x, y },
      { x: x + width, y },
      { x, y: y + height },
      { x: x + width, y: y + height },
    ].map((corner) => applyMatrix(matrix, corner));
    const xs = corners.map((corner) => corner.x);
    const ys = corners.map((corner) => corner.y);
    return [{ left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }];
  });
}

function placementOf(angle: number): LabelPlacement {
  const rad = (angle * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  if (Math.abs(dy) >= Math.abs(dx)) return dy < 0 ? "above" : "below";
  return dx >= 0 ? "right" : "left";
}

function candidates(tip: Vec2, size: { width: number; height: number }, preferred: LabelPlacement): Array<{ placement: LabelPlacement; x: number; y: number }> {
  const gaps = [12, 24, 36, 48, 60, 80];
  const all: Record<LabelPlacement, (gap: number) => { x: number; y: number }> = {
    above: (gap) => ({ x: tip.x - size.width / 2, y: tip.y - gap - size.height }),
    below: (gap) => ({ x: tip.x - size.width / 2, y: tip.y + gap }),
    left: (gap) => ({ x: tip.x - gap - size.width, y: tip.y - size.height / 2 }),
    right: (gap) => ({ x: tip.x + gap, y: tip.y - size.height / 2 }),
  };
  const order: LabelPlacement[] = ["above", "below", "right", "left"];
  return [preferred, ...order.filter((placement) => placement !== preferred)].flatMap((placement) =>
    gaps.map((gap) => ({ placement, ...all[placement](gap) }))
  );
}

function placeForceLabels(requests: LabelRequest[], options: MechanicsDiagramOptions, symbols: DiagramSpec["symbols"]): NonNullable<DiagramSpec["labels"]> {
  const fontSize = TEXT_TOKEN_SIZE["text.label"]!;
  const sizeOf = (text: string) => measureText(text, { fontSize, lineHeight: Math.round(fontSize * LINE_HEIGHT_RATIO) });
  const placed: Box[] = (options.labels ?? []).map((label) => {
    const size = sizeOf(label.text);
    return { left: label.at.x, right: label.at.x + size.width, top: label.at.y, bottom: label.at.y + size.height };
  });
  const occupied = [...symbolBoxes(symbols, mechanicsSymbols), ...placed];
  const labels: NonNullable<DiagramSpec["labels"]> = [...(options.labels ?? [])];
  for (const request of requests) {
    const size = sizeOf(request.text);
    const optionsList = candidates(request.tip, size, request.preferred);
    const free = optionsList.find((candidate) => {
      if (candidate.x < 0 || candidate.y < 0) return false;
      const box = { left: candidate.x, right: candidate.x + size.width, top: candidate.y, bottom: candidate.y + size.height };
      return !occupied.some((other) => intersects(box, other));
    });
    const chosen = free ?? optionsList[0]!;
    labels.push({ id: request.id, at: { x: Math.round(chosen.x), y: Math.round(chosen.y) }, text: request.text });
    occupied.push({ left: chosen.x, right: chosen.x + size.width, top: chosen.y, bottom: chosen.y + size.height });
  }
  return labels;
}

export function mechanicsDiagram(options: MechanicsDiagramOptions = {}): DiagramSpec {
  const width = options.width ?? 400;
  const height = options.height ?? 240;
  const symbols: DiagramSpec["symbols"] = [];
  const bodyAt = options.block?.at ?? { x: width / 2, y: height * 0.58 };

  if (options.block) {
    const size = options.block.size ?? 40;
    symbols.push({
      id: options.block.id ?? "block",
      ref: "block",
      at: bodyAt,
      ...(size !== 40 ? { scale: size / 40 } : {}),
      ...(options.block.rotate !== undefined ? { rotate: options.block.rotate } : {}),
    });
  }

  if (options.wheel) {
    const scale = options.wheel.radius ? options.wheel.radius / WHEEL_RADIUS : undefined;
    symbols.push({
      id: options.wheel.id ?? "wheel",
      ref: "wheel",
      at: options.wheel.at,
      ...(scale !== undefined ? { scale } : {}),
    });
  }

  if (options.incline) {
    symbols.push({
      id: "incline",
      ref: "incline",
      at: options.incline.at ?? { x: width / 2, y: height * 0.75 },
      rotate: options.incline.angleDeg,
    });
  } else if (options.ground !== false) {
    symbols.push({ id: "ground", ref: "ground", at: { x: width / 2, y: height * 0.8 } });
  }

  const labelRequests: LabelRequest[] = [];
  for (const force of options.forces ?? []) {
    const at = force.at ?? bodyAt;
    const magnitude = force.magnitude ?? 1;
    symbols.push({
      id: force.id,
      ref: "forceArrow",
      at,
      rotate: force.angle,
      scale: magnitude,
    });
    if (force.label) {
      const rad = (force.angle * Math.PI) / 180;
      const reach = 80 * magnitude;
      labelRequests.push({
        id: `${force.id}-label`,
        text: force.label,
        tip: { x: at.x + Math.cos(rad) * reach, y: at.y + Math.sin(rad) * reach },
        preferred: placementOf(force.angle),
      });
    }
  }

  return {
    canvas: { width, height },
    symbols,
    connectors: [],
    ...((options.labels?.length ?? 0) > 0 || labelRequests.length > 0
      ? { labels: placeForceLabels(labelRequests, options, symbols) }
      : {}),
  };
}

/** 受力图的最小领域校验：力箭头大小必须为正。 */
export function validateMechanics(spec: DiagramSpec, library: SymbolLibrary): Diagnostic[] {
  const issues: Diagnostic[] = [];
  for (const symbol of spec.symbols) {
    const def = library[symbol.ref];
    if (def?.id !== "forceArrow") continue;
    if (symbol.scale !== undefined && symbol.scale <= 0) {
      issues.push({
        code: "MECHANICS_INVALID_FORCE",
        severity: "error",
        message: `力 ${symbol.id} 的大小必须为正（scale=${symbol.scale}）`,
        targetRef: symbol.id,
      });
    }
  }
  return issues;
}

/** 力学示意图组件（内置力学符号库 + 力大小校验）。 */
const mechanicsEditorSpec: DiagramSpec = {
  canvas: { width: 400, height: 240 },
  symbols: [
    { id: "ground", ref: "ground", at: { x: 200, y: 192 } },
    { id: "wheel", ref: "wheel", at: { x: 120, y: 174 } },
    { id: "f1", ref: "forceArrow", at: { x: 120, y: 174 }, rotate: -90, scale: 1.5 },
  ],
};

export const mechanicsEditor = diagramEditor(mechanicsEditorSpec, "editor.mechanics.title");

export function mechanicsRecipe(options: Omit<DiagramRecipeOptions, "library" | "validate"> = {}) {
  return diagramRecipe({
    type: options.type ?? "diagram",
    implements: options.implements ?? ["visual.diagram.mechanics"],
    library: mechanicsSymbols,
    validate: validateMechanics,
    editor: mechanicsEditor,
  });
}
