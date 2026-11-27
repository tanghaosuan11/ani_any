import type { Vec2 } from "@aniany/contracts";

export type RouteMode = "straight" | "orthogonal" | "arc" | "curve";

function f(n: number): string {
  const clean = Math.abs(n) < 1e-9 ? 0 : n;
  return String(Math.round(clean * 1000) / 1000);
}

function p(v: Vec2): string {
  return `${f(v.x)} ${f(v.y)}`;
}

function pointsOf(from: Vec2, to: Vec2, mode: RouteMode): Vec2[] {
  if (mode === "orthogonal") {
    if (from.x === to.x || from.y === to.y) return [from, to];
    const midX = (from.x + to.x) / 2;
    return [from, { x: midX, y: from.y }, { x: midX, y: to.y }, to];
  }
  return [from, to];
}

function pathFromPoints(points: Vec2[]): string {
  return points.map((point, i) => `${i === 0 ? "M" : "L"}${p(point)}`).join(" ");
}

/**
 * 连线路由（纯函数、确定性）：straight / orthogonal / arc。
 * 只根据两端坐标决定；避障版本见 routePathAvoiding。
 */
export function routePath(from: Vec2, to: Vec2, mode: RouteMode = "straight"): string {
  if (mode === "arc") {
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const bulge = len * 0.2;
    // 中点沿法线偏移，得到稳定的弧。
    const cx = mx - (dy / len) * bulge;
    const cy = my + (dx / len) * bulge;
    return `M${p(from)} Q${f(cx)} ${f(cy)} ${p(to)}`;
  }
  return pathFromPoints(pointsOf(from, to, mode));
}

export interface RouteRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoutedPath {
  d: string;
  /** 路径上紧邻 from 的下一个点（给 from 端箭头用）。 */
  start: Vec2;
  /** 路径上紧邻 to 的上一个点（给 to 端箭头用）。 */
  end: Vec2;
  detoured?: boolean;
}

const CROSS_EPS = 0.5;
const DETOUR_GUTTER = 18;

function segmentCrossesRect(a: Vec2, b: Vec2, rect: RouteRect): boolean {
  if (a.y === b.y) {
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    return (
      a.y > rect.y + CROSS_EPS &&
      a.y < rect.y + rect.height - CROSS_EPS &&
      maxX > rect.x + CROSS_EPS &&
      minX < rect.x + rect.width - CROSS_EPS
    );
  }
  if (a.x === b.x) {
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    return (
      a.x > rect.x + CROSS_EPS &&
      a.x < rect.x + rect.width - CROSS_EPS &&
      maxY > rect.y + CROSS_EPS &&
      minY < rect.y + rect.height - CROSS_EPS
    );
  }
  return false;
}

function crossesAny(points: Vec2[], obstacles: RouteRect[]): boolean {
  for (let i = 0; i + 1 < points.length; i += 1) {
    if (obstacles.some((rect) => segmentCrossesRect(points[i]!, points[i + 1]!, rect))) return true;
  }
  return false;
}

function candidatesForPoints(from: Vec2, to: Vec2): Vec2[][] {
  if (from.x === to.x || from.y === to.y) return [[from, to]];
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  return [
    [from, { x: midX, y: from.y }, { x: midX, y: to.y }, to],
    [from, { x: to.x, y: from.y }, to],
    [from, { x: from.x, y: to.y }, to],
    [from, { x: from.x, y: midY }, { x: to.x, y: midY }, to],
  ];
}

function routed(points: Vec2[], detoured = false): RoutedPath {
  return {
    d: pathFromPoints(points),
    start: points[1] ?? points[0]!,
    end: points[points.length - 2] ?? points[points.length - 1]!,
    ...(detoured ? { detoured: true } : {}),
  };
}

/** 弧线兜底的弯曲程度（控制点离弦中点的距离 / 弦长），从小到大试。 */
const ARC_BULGES = [0.2, 0.35, 0.5, 0.7];
const ARC_SAMPLES = 24;

/** 点严格在框内（框向内收 CROSS_EPS，贴边不算）。 */
function insideRect(point: Vec2, rect: RouteRect): boolean {
  return (
    point.x > rect.x + CROSS_EPS &&
    point.x < rect.x + rect.width - CROSS_EPS &&
    point.y > rect.y + CROSS_EPS &&
    point.y < rect.y + rect.height - CROSS_EPS
  );
}

/** 端点所在（或贴着）的框：连线本来就从它的边上出发，不算障碍。 */
function touches(point: Vec2, rect: RouteRect): boolean {
  return (
    point.x >= rect.x - CROSS_EPS &&
    point.x <= rect.x + rect.width + CROSS_EPS &&
    point.y >= rect.y - CROSS_EPS &&
    point.y <= rect.y + rect.height + CROSS_EPS
  );
}

/** 二次贝塞尔（控制点 c）采样点是否进入任何障碍；c 取弦中点时即直线。 */
function curveHits(from: Vec2, c: Vec2, to: Vec2, obstacles: readonly RouteRect[]): boolean {
  for (let i = 1; i < ARC_SAMPLES; i += 1) {
    const t = i / ARC_SAMPLES;
    const u = 1 - t;
    const point = { x: u * u * from.x + 2 * u * t * c.x + t * t * to.x, y: u * u * from.y + 2 * u * t * c.y + t * t * to.y };
    if (obstacles.some((rect) => insideRect(point, rect))) return true;
  }
  return false;
}

/**
 * 直线避障：直线不压任何框（两端所在的框除外）就画直线；否则依次试向两侧鼓出的弧线（弯曲从小到大，
 * lane 决定先试哪一侧，多条绕行线错开），取第一条不压框的；都不行时仍画直线。
 */
function straightAvoiding(from: Vec2, to: Vec2, obstacles: readonly RouteRect[], lane: number): RoutedPath {
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const blocking = obstacles.filter((rect) => rect.width > 0 && rect.height > 0 && !touches(from, rect) && !touches(to, rect));
  const straight = { d: routePath(from, to, "straight"), start: to, end: from };
  if (blocking.length === 0 || !curveHits(from, mid, to, blocking)) return straight;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const normal = { x: -dy / len, y: dx / len };
  const sides = lane % 2 === 0 ? [1, -1] : [-1, 1];
  for (const bulge of ARC_BULGES) {
    for (const side of sides) {
      const c = { x: mid.x + normal.x * len * bulge * side, y: mid.y + normal.y * len * bulge * side };
      if (!curveHits(from, c, to, blocking)) return { d: `M${p(from)} Q${f(c.x)} ${f(c.y)} ${p(to)}`, start: c, end: c, detoured: true };
    }
  }
  return straight;
}

/**
 * 正交避障：优先尝试多种 L 折线；都穿过符号时，再从符号包围盒外侧绕行。
 * lane 用于多条回线交替走不同侧，保证确定性。
 */
export function routePathAvoiding(
  from: Vec2,
  to: Vec2,
  mode: RouteMode = "straight",
  obstacles: RouteRect[] = [],
  lane = 0
): RoutedPath {
  if (mode === "straight") return straightAvoiding(from, to, obstacles, lane);
  if (mode === "curve") return routeThrough(from, [], to, "curve");
  if (mode !== "orthogonal") {
    const base = pointsOf(from, to, mode);
    return { d: routePath(from, to, mode), start: base[1] ?? to, end: base[base.length - 2] ?? from };
  }

  const candidates = candidatesForPoints(from, to);
  const first = candidates[0]!;
  for (const points of candidates) {
    if (!crossesAny(points, obstacles)) return routed(points);
  }

  const relevant = obstacles.filter(
    (rect) =>
      rect.x < Math.max(from.x, to.x) &&
      rect.x + rect.width > Math.min(from.x, to.x) &&
      rect.y < Math.max(from.y, to.y) &&
      rect.y + rect.height > Math.min(from.y, to.y)
  );
  const boxes = relevant.length > 0 ? relevant : obstacles;
  const top = Math.min(from.y, to.y, ...boxes.map((r) => r.y));
  const bottom = Math.max(from.y, to.y, ...boxes.map((r) => r.y + r.height));
  const left = Math.min(from.x, to.x, ...boxes.map((r) => r.x));
  const right = Math.max(from.x, to.x, ...boxes.map((r) => r.x + r.width));

  const horizontal: Vec2[][] = [
    [from, { x: from.x, y: top - DETOUR_GUTTER }, { x: to.x, y: top - DETOUR_GUTTER }, to],
    [from, { x: from.x, y: bottom + DETOUR_GUTTER }, { x: to.x, y: bottom + DETOUR_GUTTER }, to],
  ];
  const vertical: Vec2[][] = [
    [from, { x: left - DETOUR_GUTTER, y: from.y }, { x: left - DETOUR_GUTTER, y: to.y }, to],
    [from, { x: right + DETOUR_GUTTER, y: from.y }, { x: right + DETOUR_GUTTER, y: to.y }, to],
  ];
  const ordered = lane % 2 === 0 ? [...horizontal, ...vertical] : [...horizontal.slice(1), horizontal[0]!, ...vertical.slice(1), vertical[0]!];
  for (const points of ordered) {
    if (!crossesAny(points, obstacles)) return routed(points, true);
  }
  return routed(ordered[0] ?? first, true);
}

/** 主方向单位向量：横向为主取水平，否则取竖直。 */
function axisOf(v: Vec2): Vec2 {
  if (Math.abs(v.x) >= Math.abs(v.y)) return { x: Math.sign(v.x) || 1, y: 0 };
  return { x: 0, y: Math.sign(v.y) || 1 };
}

/**
 * 经过途经点的连线：orthogonal 画折线，其余画平滑曲线（相邻两点之间用三次贝塞尔）。
 * 切线：两端用给定的出线方向（startDir：从起点出去的方向；endDir：从终点那一侧向外的方向，曲线逆着它进入），
 * 没给时取该段的主方向；途经点处顺着前后两点的走向。经过通道时平直、拐弯处圆滑，整条线一阶连续。
 * start / end 取曲线两端的切线方向点（给箭头用）。
 */
export function routeThrough(
  from: Vec2,
  via: readonly Vec2[],
  to: Vec2,
  mode: RouteMode = "straight",
  dirs: { start?: Vec2; end?: Vec2 } = {}
): RoutedPath {
  const points = [from, ...via, to];
  if (mode === "orthogonal") return routed(points);
  const last = points.length - 1;
  const tangent = (i: number): Vec2 => {
    if (i === 0) return dirs.start ?? axisOf({ x: points[1]!.x - from.x, y: points[1]!.y - from.y });
    if (i === last) {
      const out = dirs.end ?? axisOf({ x: points[last - 1]!.x - to.x, y: points[last - 1]!.y - to.y });
      return { x: -out.x, y: -out.y };
    }
    return axisOf({ x: points[i + 1]!.x - points[i - 1]!.x, y: points[i + 1]!.y - points[i - 1]!.y });
  };
  const parts: string[] = [`M${p(from)}`];
  let start: Vec2 = to;
  let end: Vec2 = from;
  for (let i = 0; i < last; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const ta = tangent(i);
    const tb = tangent(i + 1);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    // 控制臂：沿切线方向取该段投影的一半（太短时按弦长兜底，避免急弯）。
    const arm = (t: Vec2) => Math.max(Math.abs((b.x - a.x) * t.x + (b.y - a.y) * t.y), len * 0.3) / 2;
    const c1 = { x: a.x + ta.x * arm(ta), y: a.y + ta.y * arm(ta) };
    const c2 = { x: b.x - tb.x * arm(tb), y: b.y - tb.y * arm(tb) };
    const flat = Math.abs((b.x - a.x) * ta.y - (b.y - a.y) * ta.x) < 1e-9 && ta.x === tb.x && ta.y === tb.y;
    parts.push(flat ? `L${p(b)}` : `C${p(c1)} ${p(c2)} ${p(b)}`);
    if (i === 0) start = flat ? b : c1;
    end = flat ? a : c2;
  }
  return { d: parts.join(" "), start, end };
}

/** 箭头三角（tip 在 `at`，方向为 from → at）。 */
export function arrowHead(at: Vec2, from: Vec2, size = 7): string {
  const dx = at.x - from.x;
  const dy = at.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const bx = at.x - ux * size;
  const by = at.y - uy * size;
  const half = size * 0.5;
  const a = { x: bx + px * half, y: by + py * half };
  const b = { x: bx - px * half, y: by - py * half };
  return `M${p(at)} L${p(a)} L${p(b)} Z`;
}
