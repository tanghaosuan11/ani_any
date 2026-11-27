import type { ComponentRecipe, HitArea, KernelNode, Node, PlayableInteraction, SceneDocument, TimelineEntry } from "@aniany/contracts";
import { safeAreaInsets } from "@aniany/core";
import { ctxFor } from "./expand";
import type { PlacedNode } from "./layout";
import type { Measurer } from "./measure";
import type { FlatTimeline } from "./timeline";
import type { Typesetter } from "./typeset";

/**
 * 确定性编译的内部模块：界面层（屏幕空间）。
 *
 * 与幕内布局完全分开：坐标是视口像素，不进相机取景；节点按 layoutIntent.uiSlot 放在屏幕上的固定位置。
 * 只认中立的布局意图（uiSlot / collapseTo）与 beat 时间，不认按钮、知识点等具体用途。
 */

/** 界面层命名空间：内核 id 为 `ui:<nodeId>`。 */
export const UI_NAMESPACE = "ui";
/** 浮层：与屏幕同比例、占屏幕的 2/3，居中；组件按给定盒子自行安排内容。 */
const OVERLAY_FRACTION = 2 / 3;
/** 角落入口离屏幕边缘的距离（占屏幕短边的比例；比安全区更靠边，不挡内容）。 */
const CORNER_MARGIN_RATIO = 0.025;
/** 浮层出现淡入、收起时长。 */
const UI_FADE_MS = 300;
const COLLAPSE_MS = 600;
/** 浮层在屏幕上期间，下面的幕变淡到的不透明度。 */
const UNDER_OVERLAY_OPACITY = 0.3;

export interface UiCollapse {
  /** 收起目标节点 id。 */
  target: string;
  /** 收起终点相对起点的位移（视口像素）与缩放。 */
  dx: number;
  dy: number;
  scale: number;
}

export interface UiLayout {
  placements: Map<string, PlacedNode>;
  /** 测量 / 展开共用的换行宽度（基准单位）。 */
  wrapWidth: number;
  /** 布局给定的盒子尺寸（基准单位，浮层节点）；展开时交给组件，与测量同源。 */
  boxes: Map<string, { width: number; height: number }>;
  collapses: Map<string, UiCollapse>;
}

/**
 * 界面层布局（视口像素）：
 * - overlay：与屏幕同比例、占屏幕 2/3 的盒子，屏幕居中；按讲解内容比例（contentScale）放大，盒子尺寸交给组件；
 * - top-left：贴屏幕左上角（离边缘一小段距离，比安全区更靠边），按屏幕比例放大。
 */
export function layoutUiLayer(
  nodes: Node[],
  measurer: Measurer,
  viewport: { width: number; height: number },
  screenScale: number,
  contentScale: number = screenScale
): UiLayout {
  const inset = safeAreaInsets(viewport);
  const wrapWidth = Math.max(0, viewport.width - inset.left - inset.right) / Math.max(1, screenScale);
  const margin = Math.round(Math.min(viewport.width, viewport.height) * CORNER_MARGIN_RATIO);
  const placements = new Map<string, PlacedNode>();
  const boxes = new Map<string, { width: number; height: number }>();
  // 左上角的多个入口按出现顺序横排，间距同边距。
  let cornerX = margin;
  for (const node of nodes) {
    const slot = node.layoutIntent?.uiSlot ?? "overlay";
    if (slot === "top-left") {
      const placed = place(node.id, measurer.measure(node, { maxWidth: wrapWidth }), cornerX, margin, screenScale);
      placements.set(node.id, placed);
      cornerX += placed.width + margin;
      continue;
    }
    const box = { width: (viewport.width * OVERLAY_FRACTION) / contentScale, height: (viewport.height * OVERLAY_FRACTION) / contentScale };
    boxes.set(node.id, box);
    const size = measurer.measure(node, { maxWidth: box.width, box });
    placements.set(node.id, place(node.id, size, (viewport.width - size.width * contentScale) / 2, (viewport.height - size.height * contentScale) / 2, contentScale));
  }
  const collapses = new Map<string, UiCollapse>();
  for (const node of nodes) {
    const target = node.layoutIntent?.collapseTo;
    const from = placements.get(node.id);
    const to = target ? placements.get(target) : undefined;
    if (!target || !from || !to || from.width <= 0) continue;
    collapses.set(node.id, { target, dx: to.x - from.x, dy: to.y - from.y, scale: to.width / from.width });
  }
  return { placements, wrapWidth, boxes, collapses };
}

function place(id: string, size: { width: number; height: number }, x: number, y: number, scale: number): PlacedNode {
  return { id, x: Math.round(x), y: Math.round(y), width: Math.round(size.width * scale), height: Math.round(size.height * scale), ...(scale !== 1 ? { scale } : {}) };
}

/** 界面层展开：每个节点展开成内核子树，按 placement 平移缩放；根是一个无 id 的 group。 */
export function expandUiLayer(nodes: Node[], recipes: ComponentRecipe[], layout: UiLayout, typeset?: Typesetter): KernelNode {
  const byType = new Map(recipes.map((r) => [r.type, r]));
  const children: KernelNode[] = [];
  for (const node of nodes) {
    const recipe = byType.get(node.componentType);
    if (!recipe) continue;
    const box = layout.boxes.get(node.id);
    const ctx = { ...ctxFor(UI_NAMESPACE, node.id, typeset, undefined, box?.width ?? layout.wrapWidth), ...(box ? { box } : {}) };
    const subtree = recipe.expand(node.props, ctx);
    const rooted = subtree.kind === "leaf" || subtree.kind === "group" ? { ...subtree, id: ctx.ref("root") } : subtree;
    const placed = layout.placements.get(node.id);
    const scale = placed?.scale ?? 1;
    children.push({ kind: "transform", matrix: { a: scale, b: 0, c: 0, d: scale, e: placed?.x ?? 0, f: placed?.y ?? 0 }, child: rooted });
  }
  return { kind: "group", children };
}

/**
 * 界面层时间轴（接在幕时间轴之后，按 beat 区间定时）：
 * - 节点在所属 beat 开始时淡入，之后常驻；
 * - 声明 collapseTo 的节点在所属 beat 结束时缩小并移到目标位置，然后消失；目标节点在收起完成时出现；
 * - 交互的冻结时刻 = 目标「最终形成」的时刻：要收起的取收起开始前一刻，否则取所属 beat 结束；
 * - 浮层（overlay）在屏幕上期间，所属幕变淡，视线落到浮层；收起时恢复，不收起的淡到该幕结束；
 *   点按展开浮层时同样变淡（交互的 dim，由 runtime 在展开期间应用）；
 * - 按需出现（appear=on-demand）的节点正常播放中始终隐藏，只在点按展开时显示。
 */
export function buildUiTimeline(
  ui: NonNullable<SceneDocument["ui"]>,
  layout: UiLayout,
  beatSpans: FlatTimeline["beatSpans"]
): { entries: TimelineEntry[]; end: number; interactions: PlayableInteraction[] } {
  const spanOf = new Map(beatSpans.map((span) => [span.beatId, span]));
  const collapseTargets = new Map([...layout.collapses].map(([source, collapse]) => [collapse.target, source]));
  const entries: TimelineEntry[] = [];
  let end = 0;
  const kernelId = (nodeId: string) => `${UI_NAMESPACE}:${nodeId}`;

  for (const node of ui.nodes) {
    const span = node.beatId ? spanOf.get(node.beatId) : undefined;
    if (!span) continue;
    const base = { sceneId: span.sceneId, beatId: span.beatId, nodeId: kernelId(node.id) };
    // 按需出现：正常播放中始终隐藏，只在点按展开时显示（runtime 让展开中的目标可见）。
    if (node.layoutIntent?.appear === "on-demand") {
      entries.push({ kind: "hide", ...base, at: 0 });
      continue;
    }
    const source = collapseTargets.get(node.id);
    const sourceSpan = source ? spanOf.get(ui.nodes.find((n) => n.id === source)?.beatId ?? "") : undefined;
    const showAt = sourceSpan ? sourceSpan.end + COLLAPSE_MS : span.start;
    entries.push({ kind: "show", ...base, at: showAt, duration: UI_FADE_MS, fade: sourceSpan ? 150 : UI_FADE_MS });
    end = Math.max(end, showAt + UI_FADE_MS);

    const collapse = layout.collapses.get(node.id);
    if ((node.layoutIntent?.uiSlot ?? "overlay") === "overlay") {
      entries.push({
        kind: "tween",
        sceneId: span.sceneId,
        beatId: span.beatId,
        nodeId: `scene:${span.sceneId}`,
        property: "opacity",
        keyframes: [
          { at: showAt, value: 1 },
          { at: showAt + UI_FADE_MS, value: UNDER_OVERLAY_OPACITY, easing: "easeOut" },
          ...(collapse
            ? [
                { at: span.end, value: UNDER_OVERLAY_OPACITY },
                { at: span.end + COLLAPSE_MS, value: 1, easing: "easeInOut" as const },
              ]
            : []),
        ],
      });
    }
    if (collapse) {
      const at = span.end;
      entries.push({
        kind: "tween",
        ...base,
        property: "scale",
        pivot: { x: 0, y: 0 },
        keyframes: [
          { at, value: 1 },
          { at: at + COLLAPSE_MS, value: collapse.scale, easing: "easeInOut" },
        ],
      });
      entries.push({
        kind: "tween",
        ...base,
        property: "translate",
        keyframes: [
          { at, value: { x: 0, y: 0 } },
          { at: at + COLLAPSE_MS, value: { x: collapse.dx, y: collapse.dy }, easing: "easeInOut" },
        ],
      });
      entries.push({ kind: "hide", ...base, at: at + COLLAPSE_MS, fade: 150 });
      end = Math.max(end, at + COLLAPSE_MS + 150);
    }
  }

  const sceneGroups = [...new Set(beatSpans.map((span) => `scene:${span.sceneId}`))];
  const isOverlay = (id: string) => (ui.nodes.find((n) => n.id === id)?.layoutIntent?.uiSlot ?? "overlay") === "overlay";
  // 命中区域 = 界面层布局给出的屏幕矩形（与渲染位置同源）；展开的目标按冻结时刻显示，即布局位置本身。
  const areaOf = (nodeId: string): HitArea | undefined => {
    const placed = layout.placements.get(nodeId);
    return placed ? { x: placed.x, y: placed.y, width: placed.width, height: placed.height, space: "screen" } : undefined;
  };
  const interactions: PlayableInteraction[] = (ui.interactions ?? []).flatMap((interaction) => {
    const freeze = interaction.targets.map((targetId) => {
      const target = ui.nodes.find((n) => n.id === targetId);
      const span = target?.beatId ? spanOf.get(target.beatId) : undefined;
      if (!span) return undefined;
      return layout.collapses.has(targetId) ? span.end - 1 : span.end;
    });
    if (freeze.some((t) => t === undefined)) return [];
    const triggerArea = areaOf(interaction.trigger);
    const targetAreas = interaction.targets.map(areaOf);
    const hitAreas =
      triggerArea && targetAreas.every((area) => area !== undefined) ? { trigger: triggerArea, targets: targetAreas as HitArea[] } : undefined;
    return [{
      id: interaction.id,
      kind: "reveal" as const,
      trigger: kernelId(interaction.trigger),
      targets: interaction.targets.map(kernelId),
      freezeAt: Math.min(...(freeze as number[])),
      // 展开的是浮层：与播放中一样，下面的幕变淡。
      ...(interaction.targets.some(isOverlay) ? { dim: { nodeIds: sceneGroups, opacity: UNDER_OVERLAY_OPACITY } } : {}),
      ...(hitAreas ? { hitAreas } : {}),
    }];
  });

  return { entries, end, interactions };
}
