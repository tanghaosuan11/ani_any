import type { KernelNode, Mat3, Rect } from "@aniany/contracts";
import { IDENTITY, LINE_HEIGHT_RATIO, SAFE_AREA_RATIO, TEXT_TOKEN_SIZE, TYPE_SCALE, measureText, multiply } from "@aniany/core";
import { buildFrame, type PlaybackEngine } from "@aniany/runtime";

/**
 * 调试叠加层的数据：布局框、相机、命中区域。
 *
 * 全部从 playable + 当前引擎状态推导，不改 compile、不重跑 layout：
 * - rect/ellipse 用 shape.size；
 * - text 用与 compile 同一套 measureText（按 fontSize/styleToken）；
 * - image 尝试读内联 SVG 的 width/height/viewBox；
 * - path 解析 d 的边界（曲线用控制点近似）；
 * - 布局框是“近似框”，path 的曲线/字体渲染仍可能与真实光栅略有差异。
 */

export interface OverlayOptions {
  layout: boolean;
  camera: boolean;
  hit: boolean;
}

export interface OverlayBox {
  id: string;
  kind: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
}

export interface OverlayHit {
  interactionId: string;
  role: "trigger" | "target";
  x: number;
  y: number;
  width: number;
  height: number;
  space: "screen" | "world";
}

/** 命中最上层（面积最小）且带 id 的框；匿名叶子不可选，跳过。 */
export function pickBox(boxes: readonly OverlayBox[], point: { x: number; y: number }): OverlayBox | undefined {
  let best: OverlayBox | undefined;
  for (const box of boxes) {
    if (!box.id) continue;
    if (point.x < box.x || point.y < box.y || point.x > box.x + box.width || point.y > box.y + box.height) continue;
    if (!best || box.width * box.height < best.width * best.height) best = box;
  }
  return best;
}

export interface OverlayCamera {
  cx: number;
  cy: number;
  zoom: number;
  world: Rect;
}

export interface OverlayData {
  time: number;
  viewport: { width: number; height: number };
  safeArea: Rect;
  boxes: OverlayBox[];
  /** 具名 group/transform 的包围盒（由子盒子并集算出）；画布上只有叶子有几何。 */
  groupBoxes: OverlayBox[];
  hits: OverlayHit[];
  camera?: OverlayCamera;
}

const IDENTITY_MATRIX: Mat3 = IDENTITY;

function apply(m: Mat3, point: { x: number; y: number }): { x: number; y: number } {
  return { x: m.a * point.x + m.c * point.y + m.e, y: m.b * point.x + m.d * point.y + m.f };
}

function boundsOf(m: Mat3, rect: Rect): Rect {
  const corners = [
    apply(m, { x: rect.x, y: rect.y }),
    apply(m, { x: rect.x + rect.width, y: rect.y }),
    apply(m, { x: rect.x + rect.width, y: rect.y + rect.height }),
    apply(m, { x: rect.x, y: rect.y + rect.height }),
  ];
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

function textRect(shape: Extract<KernelNode, { kind: "leaf" }>["shape"]): Rect | undefined {
  if (shape.kind !== "text") return undefined;
  const style = shape.style;
  const fontSize =
    style?.fontSize ?? (style?.token ? TEXT_TOKEN_SIZE[style.token] : undefined) ?? TYPE_SCALE.body;
  const lineHeight = Math.round(fontSize * LINE_HEIGHT_RATIO);
  const text = shape.runs.map((run) => run.text).join("");
  const metrics = measureText(text, { fontSize, lineHeight });
  return { x: 0, y: 0, width: Math.max(1, metrics.width), height: Math.max(1, metrics.height) };
}

function imageRect(shape: Extract<KernelNode, { kind: "leaf" }>["shape"]): Rect | undefined {
  if (shape.kind !== "image") return undefined;
  const ref = shape.assetRef;
  if (!ref.startsWith("<svg")) return undefined;
  const viewBox = ref.match(/viewBox="([^"]+)"/i)?.[1]?.trim().split(/[\s,]+/).map(Number);
  if (viewBox && viewBox.length === 4 && viewBox.every((value) => Number.isFinite(value))) {
    return { x: 0, y: 0, width: Math.max(1, viewBox[2]!), height: Math.max(1, viewBox[3]!) };
  }
  const width = Number(ref.match(/\bwidth="([\d.]+)(?:px)?"/i)?.[1]);
  const height = Number(ref.match(/\bheight="([\d.]+)(?:px)?"/i)?.[1]);
  if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    return { x: 0, y: 0, width, height };
  }
  return undefined;
}

/** SVG path 的近似包围盒：支持 M/L/H/V/C/S/Q/T/A/Z；曲线按控制点/端点取边界。 */
export function pathBounds(d: string): Rect | undefined {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  let index = 0;
  let command = "";
  let current = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (point: { x: number; y: number }): void => {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  };
  const number = (): number => Number(tokens[index++] ?? 0);
  while (index < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[index]!)) command = tokens[index++]!;
    if (!command) break;
    const relative = command === command.toLowerCase();
    const upper = command.toUpperCase();
    if (upper === "Z") {
      current = { ...start };
      add(current);
      command = "";
      continue;
    }
    if (upper === "M" || upper === "L" || upper === "T") {
      const x = number();
      const y = number();
      current = relative ? { x: current.x + x, y: current.y + y } : { x, y };
      if (upper === "M") start = { ...current };
      add(current);
      if (upper === "M") command = relative ? "l" : "L";
      continue;
    }
    if (upper === "H") {
      const x = number();
      current = { x: relative ? current.x + x : x, y: current.y };
      add(current);
      continue;
    }
    if (upper === "V") {
      const y = number();
      current = { x: current.x, y: relative ? current.y + y : y };
      add(current);
      continue;
    }
    if (upper === "C" || upper === "S" || upper === "Q") {
      const count = upper === "C" ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const x = number();
        const y = number();
        const point = relative ? { x: current.x + x, y: current.y + y } : { x, y };
        add(point);
        if (i === count - 1) current = point;
      }
      continue;
    }
    if (upper === "A") {
      number();
      number();
      number();
      number();
      number();
      const x = number();
      const y = number();
      current = relative ? { x: current.x + x, y: current.y + y } : { x, y };
      add(current);
      continue;
    }
    // 未知命令：跳过，防止死循环。
    break;
  }
  if (!Number.isFinite(minX)) return undefined;
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

function localRect(shape: Extract<KernelNode, { kind: "leaf" }>["shape"]): Rect | undefined {
  if (shape.kind === "rect" || shape.kind === "ellipse") {
    return { x: 0, y: 0, width: shape.size.width, height: shape.size.height };
  }
  if (shape.kind === "text") return textRect(shape);
  if (shape.kind === "image") return imageRect(shape);
  if (shape.kind === "path") return pathBounds(shape.d);
  return undefined;
}

function hitRect(rect: { x: number; y: number; width: number; height: number }, space: "screen" | "world", camera?: Mat3): Rect {
  const box = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  return space === "world" && camera ? boundsOf(camera, box) : box;
}

export function buildOverlay(engine: PlaybackEngine): OverlayData {
  const frame = buildFrame(engine);
  const viewport = engine.viewport ?? { width: 1920, height: 1080 };
  const camera = frame.camera;
  const state = engine.state();
  const boxes: OverlayBox[] = [];
  const groupBounds = new Map<string, { kind: string; minX: number; minY: number; maxX: number; maxY: number }>();

  const union = (ids: readonly string[], rect: Rect): void => {
    for (const id of ids) {
      const current = groupBounds.get(id);
      if (!current) {
        groupBounds.set(id, { kind: "group", minX: rect.x, minY: rect.y, maxX: rect.x + rect.width, maxY: rect.y + rect.height });
        continue;
      }
      current.minX = Math.min(current.minX, rect.x);
      current.minY = Math.min(current.minY, rect.y);
      current.maxX = Math.max(current.maxX, rect.x + rect.width);
      current.maxY = Math.max(current.maxY, rect.y + rect.height);
    }
  };

  const walk = (node: KernelNode, parent: Mat3, ancestors: readonly string[]): void => {
    if (node.kind === "transform") {
      const childId = node.child.kind === "transform" ? undefined : node.child.id;
      const override = childId ? frame.wrapper.get(childId) : undefined;
      walk(node.child, multiply(parent, override ?? node.matrix), ancestors);
      return;
    }
    if (node.kind === "group") {
      const override = node.id ? frame.self.get(node.id) : undefined;
      const next = override ? multiply(parent, override) : parent;
      const chain = node.id ? [...ancestors, node.id] : ancestors;
      for (const child of node.children) walk(child, next, chain);
      return;
    }
    const override = node.id ? frame.self.get(node.id) : undefined;
    const matrix = override ? multiply(parent, override) : parent;
    const rect = localRect(node.shape);
    if (!rect) return;
    const screen = camera ? boundsOf(camera, boundsOf(matrix, rect)) : boundsOf(matrix, rect);
    const id = node.id ?? "";
    const opacity = id ? (state.effectiveOpacities.get(id) ?? 1) : 1;
    if (opacity <= 0.01) return;
    union(ancestors, screen);
    boxes.push({
      id,
      kind: node.shape.kind,
      x: screen.x,
      y: screen.y,
      width: screen.width,
      height: screen.height,
      opacity,
    });
  };

  walk(engine.scene, IDENTITY_MATRIX, []);
  if (engine.ui) walk(engine.ui, IDENTITY_MATRIX, []);

  const hits: OverlayHit[] = [];
  for (const interaction of engine.interactions) {
    const areas = interaction.hitAreas;
    if (!areas) continue;
    hits.push({
      interactionId: interaction.id,
      role: "trigger",
      ...hitRect(areas.trigger, areas.trigger.space, camera),
      space: areas.trigger.space,
    });
    areas.targets.forEach((area) => {
      hits.push({
        interactionId: interaction.id,
        role: "target",
        ...hitRect(area, area.space, camera),
        space: area.space,
      });
    });
  }

  const cam = state.camera;
  const overlayCamera: OverlayCamera | undefined =
    cam && engine.viewport
      ? {
          cx: cam.cx,
          cy: cam.cy,
          zoom: cam.zoom,
          world: {
            x: cam.cx - engine.viewport.width / (2 * cam.zoom),
            y: cam.cy - engine.viewport.height / (2 * cam.zoom),
            width: engine.viewport.width / cam.zoom,
            height: engine.viewport.height / cam.zoom,
          },
        }
      : undefined;

  const safeArea: Rect = {
    x: viewport.width * SAFE_AREA_RATIO.left,
    y: viewport.height * SAFE_AREA_RATIO.top,
    width: viewport.width * (1 - SAFE_AREA_RATIO.left - SAFE_AREA_RATIO.right),
    height: viewport.height * (1 - SAFE_AREA_RATIO.top - SAFE_AREA_RATIO.bottom),
  };

  return {
    time: state.time,
    viewport,
    safeArea,
    boxes: boxes.sort((a, b) => b.width * b.height - a.width * a.height),
    groupBoxes: [...groupBounds.entries()].map(([id, bounds]) => ({
      id,
      kind: bounds.kind,
      x: bounds.minX,
      y: bounds.minY,
      width: bounds.maxX - bounds.minX,
      height: bounds.maxY - bounds.minY,
      opacity: 1,
    })),
    hits,
    ...(overlayCamera ? { camera: overlayCamera } : {}),
  };
}
