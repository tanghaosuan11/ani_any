import type { KernelNode, Mat3 } from "@aniany/contracts";
import { IDENTITY, applyEasing, multiply, rotateRadians, scale, translate } from "@aniany/core";
import type { PlaybackEngine, PlaybackState } from "./engine";

/**
 * 逐帧计划（FramePlan）：某一时刻每个节点在画面上的状态，与平台无关。
 *
 * 时间轴采样、矩阵合成、不透明度合成、高亮状态都在这里算好；
 * 各渲染端（Web DOM、原生 Skia 等）只负责绘制。只在 runtime 内部使用，不持久化、不进 contracts。
 */

export type HighlightStyle = PlaybackState["highlightedNodes"][number]["style"];

/** 单个节点本帧的属性；字段缺省表示本帧不设置：渲染端清空该属性，回到默认或跟随父级。 */
export interface NodeFrame {
  /** 节点自身的不透明度（不含父级）；缺省 = 跟随父级。 */
  opacity?: number;
  /** 描边画出进度 0..1。 */
  draw?: number;
  /** 虚线偏移（电流 / 链条流动）。 */
  dashOffset?: number;
  /** 变形后的路径（编译期烘焙的逐帧 d）。 */
  pathD?: string;
  /** 正在高亮时的样式。 */
  highlight?: HighlightStyle;
}

export interface FramePlan {
  time: number;
  /** 场景层的相机矩阵（世界坐标 → 屏幕坐标，原点在左上角）；缺省 = 无相机（1:1）。 */
  camera?: Mat3;
  /**
   * 外层 transform 包装的矩阵（键是包装里的子节点 id）。渲染端写在包装上。
   * 与 self 互斥：同一个 id 只出现在其中一张表里。
   */
  wrapper: Map<string, Mat3>;
  /** 没有被包装的节点自身的矩阵（内核基础矩阵 + 移动 / 补间）。渲染端写在节点上。 */
  self: Map<string, Mat3>;
  /** 本帧有属性要设置的节点（没有条目 = 全部取默认）。 */
  nodes: Map<string, NodeFrame>;
  narration?: string;
  /** 处于展开状态的界面交互 id。 */
  revealed: string[];
}

/**
 * 动画目标与其基础矩阵。节点外层有 transform 包装时，动画叠加在包装矩阵上，
 * 不覆盖内核里的旋转 / 缩放；否则基础矩阵为单位矩阵。按场景树、界面层树的深度优先顺序收集，包装优先。
 */
export function animationTargets(roots: KernelNode[]): Map<string, Mat3> {
  return walkTargets(roots).targets;
}

/** 动画目标与「矩阵归谁」：包装优先，同一个 id 只会进其中一边。 */
function walkTargets(roots: KernelNode[]): { targets: Map<string, Mat3>; wrapped: Set<string> } {
  const targets = new Map<string, Mat3>();
  const wrapped = new Set<string>();
  const walk = (node: KernelNode): void => {
    if (node.kind === "transform") {
      const childId = (node.child as { id?: string }).id;
      if (childId) {
        targets.set(childId, { ...node.matrix });
        wrapped.add(childId);
      }
      walk(node.child);
      return;
    }
    if (node.id && !targets.has(node.id)) targets.set(node.id, IDENTITY);
    if (node.kind === "group") for (const child of node.children) walk(child);
  };
  for (const root of roots) walk(root);
  return { targets, wrapped };
}

/** 带 id 的编组在内核里声明的静态不透明度。 */
export function staticOpacities(roots: KernelNode[]): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (node: KernelNode): void => {
    if (node.kind === "transform") return walk(node.child);
    if (node.kind !== "group") return;
    if (node.id && node.opacity !== undefined) out.set(node.id, node.opacity);
    for (const child of node.children) walk(child);
  };
  for (const root of roots) walk(root);
  return out;
}

interface TreeFacts {
  targets: Map<string, Mat3>;
  wrapped: ReadonlySet<string>;
  statics: Map<string, number>;
}

const treeCache = new WeakMap<PlaybackEngine, TreeFacts>();

/** 内核树的静态事实只算一次（每个引擎一份）。 */
function treeOf(engine: PlaybackEngine): TreeFacts {
  let facts = treeCache.get(engine);
  if (!facts) {
    const roots = engine.ui ? [engine.scene, engine.ui] : [engine.scene];
    facts = { ...walkTargets(roots), statics: staticOpacities(roots) };
    treeCache.set(engine, facts);
  }
  return facts;
}

/** 同一节点有多条记录时取第一条。 */
function firstBy<T extends { nodeId: string }>(items: T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const item of items) if (!out.has(item.nodeId)) out.set(item.nodeId, item);
  return out;
}

export function buildFrame(engine: PlaybackEngine): FramePlan {
  const state = engine.state();

  const vp = engine.viewport;
  const cam = state.camera;
  const camera: Mat3 | undefined =
    cam && vp
      ? { a: cam.zoom, b: 0, c: 0, d: cam.zoom, e: vp.width / 2 - cam.cx * cam.zoom, f: vp.height / 2 - cam.cy * cam.zoom }
      : undefined;

  // 矩阵：基础矩阵 + move 平移 delta + tween 的 translate / rotate / scale（绕 pivot）。
  const moving = firstBy(state.movingNodes);
  const wrapper = new Map<string, Mat3>();
  const self = new Map<string, Mat3>();
  const { targets, wrapped, statics } = treeOf(engine);
  for (const [id, base] of targets) {
    const anim = state.animated.get(id);
    let dx = 0;
    let dy = 0;
    const mv = moving.get(id);
    if (mv) {
      const sx = mv.from?.x ?? base.e;
      const sy = mv.from?.y ?? base.f;
      const p = applyEasing(mv.progress, mv.easing);
      dx += sx + (mv.to.x - sx) * p - base.e;
      dy += sy + (mv.to.y - sy) * p - base.f;
    }
    if (anim?.translate) {
      dx += anim.translate.x;
      dy += anim.translate.y;
    }
    let m = multiply(translate(dx, dy), base);
    if (anim && (anim.rotate !== undefined || anim.scale !== undefined)) {
      const pivot = anim.pivot ?? { x: 0, y: 0 };
      let local = translate(pivot.x, pivot.y);
      if (anim.rotate !== undefined) local = multiply(local, rotateRadians((anim.rotate * Math.PI) / 180));
      if (anim.scale !== undefined) local = multiply(local, scale(anim.scale));
      local = multiply(local, translate(-pivot.x, -pivot.y));
      m = multiply(m, local);
    }
    (wrapped.has(id) ? wrapper : self).set(id, m);
  }

  // 节点属性：自身不透明度 = show/hide 的值 × 补间 opacity × 编组的静态 opacity（缺的项不参与；全缺 = 跟随父级）。
  const highlighted = firstBy(state.highlightedNodes);
  const ids = new Set<string>([...state.opacities.keys(), ...state.animated.keys(), ...highlighted.keys(), ...statics.keys()]);
  const nodes = new Map<string, NodeFrame>();
  for (const id of ids) {
    const anim = state.animated.get(id);
    const own = state.opacities.get(id);
    const dynamic = own === undefined ? anim?.opacity : anim?.opacity !== undefined ? own * anim.opacity : own;
    const fixed = statics.get(id);
    const opacity = fixed === undefined ? dynamic : dynamic === undefined ? fixed : dynamic * fixed;
    const highlight = highlighted.get(id)?.style;
    nodes.set(id, {
      ...(opacity !== undefined ? { opacity } : {}),
      ...(anim?.draw !== undefined ? { draw: anim.draw } : {}),
      ...(anim?.dashOffset !== undefined ? { dashOffset: anim.dashOffset } : {}),
      ...(anim?.pathD !== undefined ? { pathD: anim.pathD } : {}),
      ...(highlight ? { highlight } : {}),
    });
  }

  return {
    time: state.time,
    ...(camera ? { camera } : {}),
    wrapper,
    self,
    nodes,
    ...(state.narration !== undefined ? { narration: state.narration } : {}),
    revealed: state.revealed,
  };
}

/** 包装节点的矩阵：只有外层 transform 包装的子节点有。 */
export function wrapperTransform(frame: FramePlan, id: string | undefined): Mat3 | undefined {
  return id ? frame.wrapper.get(id) : undefined;
}

/**
 * 节点自己的矩阵。被 transform 包装的节点返回 `undefined`：矩阵归包装，
 * 后端在包装上已经用过一次，不能再作用到节点本身。
 */
export function ownTransform(frame: FramePlan, id: string | undefined, wrapped: boolean): Mat3 | undefined {
  if (wrapped || !id) return undefined;
  return frame.self.get(id);
}

/** 动画目标 id 的最终矩阵（包装 / 自身互斥）；给按元素挂矩阵的后端用。 */
export function targetTransform(frame: FramePlan, id: string | undefined): Mat3 | undefined {
  return id ? (frame.wrapper.get(id) ?? frame.self.get(id)) : undefined;
}

/** 节点自身不透明度：有 id 的取 FramePlan（已含编组静态 opacity），没有 id 的取内核声明。 */
export function nodeOpacity(frame: FramePlan, node: { id?: string; opacity?: number }): number | undefined {
  return (node.id ? frame.nodes.get(node.id)?.opacity : undefined) ?? node.opacity;
}
