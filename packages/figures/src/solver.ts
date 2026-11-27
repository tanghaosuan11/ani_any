import type {
  Diagnostic,
  DiagramGraph,
  DiagramPart,
  SymbolDef,
  SymbolLibrary,
  Vec2,
} from "@aniany/contracts";

/**
 * 示意图级约束求解（PBD / 位置松弛）。
 *
 * 支持：distance（刚性连杆）、coincident（重合关节）、anchor（固定 pin）。
 * 只解平移（part.at），旋转/缩放保持 graph 初值；面向示意级，不追求 CAD 精度。
 *
 * 确定性：约束按 id 稳定排序、固定迭代次数、无随机；同输入同输出。
 */

export interface SolveOptions {
  /** 最大迭代次数（默认 80）。 */
  iterations?: number;
  /** 收敛阈值（默认 0.01 局部坐标像素）。 */
  tolerance?: number;
}

export interface SolvedPart {
  id: string;
  at: Vec2;
  rotate?: number;
  scale?: number;
}

export interface SolveResult {
  parts: SolvedPart[];
  diagnostics: Diagnostic[];
  iterations: number;
  maxResidual: number;
}

const DEFAULT_ITERATIONS = 80;
const DEFAULT_TOLERANCE = 0.01;

interface MutablePart {
  part: DiagramPart;
  def: SymbolDef;
  at: Vec2;
  fixed: boolean;
}

/** 局部 pin → 世界坐标：T(at)·T(pivot)·R·S·T(-pivot)。 */
function pinWorld(part: DiagramPart, at: Vec2, def: SymbolDef, pin: string): Vec2 | undefined {
  const local = def.pins[pin];
  if (!local) return undefined;
  const pivot = part.pivot ?? def.pivot ?? { x: 0, y: 0 };
  const rad = ((part.rotate ?? 0) * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const scale = part.scale ?? 1;
  const dx = (local.x - pivot.x) * scale;
  const dy = (local.y - pivot.y) * scale;
  return {
    x: at.x + pivot.x + c * dx - s * dy,
    y: at.y + pivot.y + s * dx + c * dy,
  };
}

function compareId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function diag(
  issues: Diagnostic[],
  code: string,
  severity: Diagnostic["severity"],
  message: string,
  targetRef?: string
): void {
  issues.push({ code, severity, message, ...(targetRef ? { targetRef } : {}) });
}

export function solveGraph(graph: DiagramGraph, library: SymbolLibrary, options: SolveOptions = {}): SolveResult {
  const iterations = Math.max(1, Math.round(options.iterations ?? DEFAULT_ITERATIONS));
  const tolerance = Math.max(1e-6, options.tolerance ?? DEFAULT_TOLERANCE);
  const issues: Diagnostic[] = [];
  const byId = new Map<string, MutablePart>();

  for (const part of graph.parts) {
    if (byId.has(part.id)) {
      diag(issues, "GRAPH_DUPLICATE_ID", "error", `part id 重复：${part.id}`, part.id);
      continue;
    }
    const def = library[part.ref];
    if (!def) {
      diag(issues, "GRAPH_UNKNOWN_SYMBOL", "error", `part ${part.id} 引用了未知符号 ${part.ref}`, part.id);
      continue;
    }
    byId.set(part.id, { part, def, at: { ...part.at }, fixed: false });
  }

  const constraints = [...graph.constraints].sort(compareId);
  const seenConstraintIds = new Set<string>();
  for (const c of constraints) {
    if (seenConstraintIds.has(c.id)) {
      diag(issues, "GRAPH_DUPLICATE_ID", "error", `constraint id 重复：${c.id}`, c.id);
    }
    seenConstraintIds.add(c.id);
  }

  const checkedPins = new Set<string>();
  const checkPin = (ref: { part: string; pin: string }, constraintId: string): MutablePart | undefined => {
    const part = byId.get(ref.part);
    if (!part) {
      const key = `part:${ref.part}`;
      if (!checkedPins.has(key)) {
        checkedPins.add(key);
        diag(issues, "GRAPH_UNKNOWN_PART", "error", `约束 ${constraintId} 引用了不存在的 part ${ref.part}`, constraintId);
      }
      return undefined;
    }
    if (!(ref.pin in part.def.pins)) {
      const key = `pin:${ref.part}#${ref.pin}`;
      if (!checkedPins.has(key)) {
        checkedPins.add(key);
        diag(issues, "GRAPH_UNKNOWN_PIN", "error", `part ${ref.part}（${part.part.ref}）没有 pin ${ref.pin}`, constraintId);
      }
      return undefined;
    }
    return part;
  };

  // 预计算刚性长度（缺省 = 初始姿态距离）。
  const lengths = new Map<string, number>();
  for (const c of constraints) {
    if (c.kind !== "distance" || c.length !== undefined) continue;
    const a = checkPin(c.a, c.id);
    const b = checkPin(c.b, c.id);
    if (!a || !b) continue;
    const pa = pinWorld(a.part, a.at, a.def, c.a.pin);
    const pb = pinWorld(b.part, b.at, b.def, c.b.pin);
    if (!pa || !pb) continue;
    lengths.set(c.id, Math.hypot(pb.x - pa.x, pb.y - pa.y));
  }

  // 先应用 anchors（固定 pin 到目标坐标）。
  for (const c of constraints) {
    if (c.kind !== "anchor") continue;
    const part = checkPin(c.a, c.id);
    if (!part) continue;
    const p = pinWorld(part.part, part.at, part.def, c.a.pin);
    if (!p) continue;
    part.at.x += c.at.x - p.x;
    part.at.y += c.at.y - p.y;
    part.fixed = true;
  }

  // anchor 冲突：同 part 的多个 anchor 无法同时满足。
  for (const c of constraints) {
    if (c.kind !== "anchor") continue;
    const part = byId.get(c.a.part);
    if (!part) continue;
    const p = pinWorld(part.part, part.at, part.def, c.a.pin);
    if (!p) continue;
    if (Math.hypot(p.x - c.at.x, p.y - c.at.y) > tolerance) {
      diag(issues, "GRAPH_OVER_CONSTRAINED", "error", `anchor ${c.id} 与其它 anchor 冲突`, c.id);
    }
  }

  let usedIterations = 0;
  let maxResidual = 0;
  let overConstrained = false;

  for (let i = 0; i < iterations; i++) {
    usedIterations = i + 1;
    let iterMax = 0;

    for (const c of constraints) {
      if (c.kind === "anchor") continue;
      const a = checkPin(c.a, c.id);
      const b = checkPin(c.b, c.id);
      if (!a || !b) continue;
      const pa = pinWorld(a.part, a.at, a.def, c.a.pin);
      const pb = pinWorld(b.part, b.at, b.def, c.b.pin);
      if (!pa || !pb) continue;

      const target = c.kind === "distance" ? (c.length ?? lengths.get(c.id) ?? 0) : 0;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const dist = Math.hypot(dx, dy);
      const residual = dist - target;
      iterMax = Math.max(iterMax, Math.abs(residual));

      if (a.fixed && b.fixed) {
        if (Math.abs(residual) > tolerance) overConstrained = true;
        continue;
      }

      const ux = dist > 1e-9 ? dx / dist : 1;
      const uy = dist > 1e-9 ? dy / dist : 0;
      const wa = a.fixed ? 0 : b.fixed ? 1 : 0.5;
      const wb = b.fixed ? 0 : a.fixed ? 1 : 0.5;

      a.at.x += ux * residual * wa;
      a.at.y += uy * residual * wa;
      b.at.x -= ux * residual * wb;
      b.at.y -= uy * residual * wb;
    }

    maxResidual = iterMax;
    if (iterMax <= tolerance) break;
  }

  if (overConstrained) {
    diag(issues, "GRAPH_OVER_CONSTRAINED", "error", "存在两端均固定的约束，无法满足");
  }
  if (byId.size > 0 && ![...byId.values()].some((p) => p.fixed)) {
    diag(issues, "GRAPH_UNDER_CONSTRAINED", "warning", "图没有 anchor，整体可自由平移");
  }
  if (maxResidual > tolerance) {
    diag(issues, "GRAPH_NOT_CONVERGED", "warning", `约束在 ${usedIterations} 次迭代后残差 ${maxResidual.toFixed(3)} > ${tolerance}`);
  }

  const parts: SolvedPart[] = [];
  for (const part of graph.parts) {
    const solved = byId.get(part.id);
    if (!solved) continue;
    parts.push({
      id: part.id,
      at: { x: solved.at.x, y: solved.at.y },
      ...(part.rotate !== undefined ? { rotate: part.rotate } : {}),
      ...(part.scale !== undefined ? { scale: part.scale } : {}),
    });
  }

  return { parts, diagnostics: issues, iterations: usedIterations, maxResidual };
}
