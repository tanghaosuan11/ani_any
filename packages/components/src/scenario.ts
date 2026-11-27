import { z } from "zod";
import {
  SCENARIO_PART_PREFIX as P,
  ScenarioVisualSchema,
  scenarioPartNames,
  type ComponentEditorSpec,
  type ComponentRecipe,
  type KernelNode,
  type Rect,
  type ScenarioColumn,
  type ScenarioEntity,
  type ScenarioMark,
  type ScenarioRelation,
  type ScenarioTag,
  type ScenarioTone,
  type ScenarioVisual,
} from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TYPE_SCALE, measureText } from "@aniany/core";
import { defineComponent } from "./define-component";

/**
 * 情景图组件（implements visual.scenario）：把「谁、什么、什么关系」画成一张可逐步展开的图。
 *
 * - 实体按列摆放（列 = 情节阶段，如一审 / 二审 / 再审），列内自上而下；不接受坐标。
 * - 实体是带图标的卡片（人物 / 机构 / 文书 / 合议庭）；状态标签挂在卡片下方；关系是带标签的箭头，
 *   可「被拦住」（画到一半被横杠挡住）；勾 / 叉标在卡片上。
 * - 每个元素都是可单独显示 / 隐藏的子部件，命名按合同约定（`SCENARIO_PART_PREFIX`：c- / e- / t- / r- / m-），
 *   由时间轴按讲解步骤逐个出现。组件只处理情景数据（合同 `ScenarioVisual`）。
 */

/** 组件 props 即合同里的情景画面；`progress` 是讲解进度，不进入情景事实。 */
export type ScenarioProps = ScenarioVisual & { progress?: string };

const scenarioPropsSchema = ScenarioVisualSchema.extend({ progress: z.string().optional() });

const scenarioEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.scenario.title",
  defaults: {
    columns: [
      { id: "c0", title: "Party", entities: ["a"] },
      { id: "c1", title: "Court", entities: ["b"] },
    ],
    entities: [
      { id: "a", kind: "person", label: "A" },
      { id: "b", kind: "institution", label: "B" },
    ],
    relations: [{ id: "r1", from: "a", to: "b", label: "appeals" }],
  },
  fields: [
    { path: "/columns", labelKey: "editor.field.columns", control: "list" },
    { path: "/entities", labelKey: "editor.field.entities", control: "list" },
    { path: "/relations", labelKey: "editor.field.relations", control: "list" },
    { path: "/tags", labelKey: "editor.field.tags", control: "list", advanced: true },
    { path: "/marks", labelKey: "editor.field.marks", control: "list", advanced: true },
  ],
};

const CARD_W = 150;
const CARD_H = 78;
const ICON = 30;
const COL_GAP = 120;
const ITEM_GAP = 30;
const PAD = 16;
const TITLE_SIZE = TYPE_SCALE.caption;
const LABEL_SIZE = TYPE_SCALE.label;
const TAG_SIZE = TYPE_SCALE.caption;
const TAG_H = Math.round(TAG_SIZE * LINE_HEIGHT_RATIO) + 6;
const TAG_GAP = 5;
const PROGRESS_SIZE = TYPE_SCALE.caption;
const PROGRESS_GAP = 8;
const PROGRESS_PAD_X = 8;
const PROGRESS_PAD_Y = 4;
const PROGRESS_H = Math.round(PROGRESS_SIZE * LINE_HEIGHT_RATIO) + PROGRESS_PAD_Y * 2;
/** 跨列关系从上方绕过中间的列；有这类关系时顶部留出拱形的空间。 */
const ARCH_H = 56;

const TONE_TOKEN: Record<ScenarioTone, string> = {
  neutral: "line.strong",
  primary: "accent.primary",
  success: "accent.success",
  warn: "accent.warn",
  error: "accent.error",
};

const round = (n: number) => Math.round(n * 10) / 10;
const textWidth = (text: string, fontSize: number) => measureText(text, { fontSize }).width;

interface Placed {
  entity: ScenarioEntity;
  column: number;
  card: Rect;
  tags: Array<{ tag: ScenarioTag; rect: Rect }>;
}

interface ScenarioLayout {
  width: number;
  height: number;
  titles: Array<{ column: ScenarioColumn; x: number; y: number }>;
  placed: Map<string, Placed>;
  progress?: { text: string; x: number; y: number; width: number; height: number };
}

function hasArch(p: ScenarioProps, columnOf: Map<string, number>): boolean {
  return (p.relations ?? []).some((r) => Math.abs((columnOf.get(r.from) ?? 0) - (columnOf.get(r.to) ?? 0)) > 1);
}

function layoutScenario(p: ScenarioProps): ScenarioLayout {
  const byId = new Map(p.entities.map((e) => [e.id, e]));
  const columnOf = new Map(p.columns.flatMap((column, index) => column.entities.map((id) => [id, index] as const)));
  const tagsOf = (id: string) => (p.tags ?? []).filter((tag) => tag.entity === id);
  const titleH = p.columns.some((c) => c.title) ? Math.round(TITLE_SIZE * LINE_HEIGHT_RATIO) + 12 : 0;
  const progressH = p.progress ? PROGRESS_H + PROGRESS_GAP : 0;
  const top = PAD + progressH + (hasArch(p, columnOf) ? ARCH_H : 0) + titleH;
  const placed = new Map<string, Placed>();
  const titles: ScenarioLayout["titles"] = [];
  let height = top;
  p.columns.forEach((column, index) => {
    const x = PAD + index * (CARD_W + COL_GAP);
    if (column.title) titles.push({ column, x, y: top - titleH });
    let y = top;
    for (const id of column.entities) {
      const entity = byId.get(id);
      if (!entity) continue;
      const card = { x, y, width: CARD_W, height: CARD_H };
      y += CARD_H;
      const tags = tagsOf(id).map((tag) => {
        const width = Math.max(CARD_W * 0.6, textWidth(tag.text, TAG_SIZE) + 16);
        const rect = { x: x + (CARD_W - width) / 2, y: y + TAG_GAP, width, height: TAG_H };
        y += TAG_GAP + TAG_H;
        return { tag, rect };
      });
      placed.set(id, { entity, column: index, card, tags });
      y += ITEM_GAP;
    }
    height = Math.max(height, y - ITEM_GAP);
  });
  const width = PAD * 2 + p.columns.length * CARD_W + Math.max(0, p.columns.length - 1) * COL_GAP;
  const progressWidth = p.progress ? Math.round(textWidth(p.progress, PROGRESS_SIZE) + PROGRESS_PAD_X * 2) : 0;
  const progress = p.progress
    ? { text: p.progress, x: Math.round(width - PAD - progressWidth), y: PAD, width: progressWidth, height: PROGRESS_H }
    : undefined;
  return { width: Math.round(width), height: Math.round(height + PAD), titles, placed, ...(progress ? { progress } : {}) };
}

/* ---- 内核构件 ---- */

function at(x: number, y: number, child: KernelNode): KernelNode {
  return { kind: "transform", matrix: { a: 1, b: 0, c: 0, d: 1, e: round(x), f: round(y) }, child };
}

function text(content: string, fontSize: number, token: string, weight?: "bold"): KernelNode {
  return {
    kind: "leaf",
    shape: { kind: "text", runs: [{ text: content }], style: { fontSize, lineHeight: LINE_HEIGHT_RATIO, ...(weight ? { weight } : {}) } },
    paint: [{ kind: "fill", token }],
  };
}

/** 文字居中放在 (cx, cy)。 */
function centeredText(content: string, fontSize: number, token: string, cx: number, cy: number, weight?: "bold"): KernelNode {
  const lineH = fontSize * LINE_HEIGHT_RATIO;
  return at(cx - textWidth(content, fontSize) / 2, cy - lineH / 2, text(content, fontSize, token, weight));
}

function path(d: string, paint: { fill?: string; stroke?: string; width?: number; dash?: number[] }): KernelNode {
  return {
    kind: "leaf",
    shape: { kind: "path", d },
    paint: [
      ...(paint.fill ? [{ kind: "fill" as const, token: paint.fill }] : []),
      ...(paint.stroke ? [{ kind: "stroke" as const, token: paint.stroke, width: paint.width ?? 2, ...(paint.dash ? { dash: paint.dash } : {}) }] : []),
    ],
  };
}

function circlePath(cx: number, cy: number, r: number): string {
  return `M${round(cx - r)} ${round(cy)} A${r} ${r} 0 1 0 ${round(cx + r)} ${round(cy)} A${r} ${r} 0 1 0 ${round(cx - r)} ${round(cy)} Z`;
}

function roundedRect(r: Rect, c: number): string {
  const { x, y, width: w, height: h } = r;
  return (
    `M${round(x + c)} ${round(y)} H${round(x + w - c)} Q${round(x + w)} ${round(y)} ${round(x + w)} ${round(y + c)} ` +
    `V${round(y + h - c)} Q${round(x + w)} ${round(y + h)} ${round(x + w - c)} ${round(y + h)} ` +
    `H${round(x + c)} Q${round(x)} ${round(y + h)} ${round(x)} ${round(y + h - c)} V${round(y + c)} Q${round(x)} ${round(y)} ${round(x + c)} ${round(y)} Z`
  );
}

/** 小人：头 + 身体（s 为图标边长）。 */
function personIcon(x: number, y: number, s: number, token: string): KernelNode[] {
  const k = s / 30;
  const p = (px: number, py: number) => `${round(x + px * k)} ${round(y + py * k)}`;
  return [
    path(circlePath(x + 15 * k, y + 8 * k, 6 * k), { fill: token }),
    path(`M${p(4, 29)} Q${p(4, 16)} ${p(15, 16)} Q${p(26, 16)} ${p(26, 29)} Z`, { fill: token }),
  ];
}

function institutionIcon(x: number, y: number, token: string): KernelNode[] {
  const p = (px: number, py: number) => `${round(x + px)} ${round(y + py)}`;
  const pillars = [5, 10.5, 16, 21.5].map((px) => `M${p(px, 12)} H${round(x + px + 3.5)} V${round(y + 25)} H${round(x + px)} Z`).join(" ");
  return [path(`M${p(2, 10)} L${p(15, 2)} L${p(28, 10)} Z ${pillars} M${p(2, 26)} H${round(x + 28)} V${round(y + 29)} H${round(x + 2)} Z`, { fill: token })];
}

function documentIcon(x: number, y: number, token: string): KernelNode[] {
  const p = (px: number, py: number) => `${round(x + px)} ${round(y + py)}`;
  return [
    path(`M${p(7, 2)} H${round(x + 19)} L${p(25, 8)} V${round(y + 29)} H${round(x + 7)} Z`, { fill: "fill.surface", stroke: token, width: 2 }),
    path(`M${p(19, 2)} V${round(y + 8)} H${round(x + 25)} M${p(10, 14)} H${round(x + 22)} M${p(10, 19)} H${round(x + 22)} M${p(10, 24)} H${round(x + 18)}`, { stroke: token, width: 1.5 }),
  ];
}

function entityNode(placed: Placed, ref: (id: string) => string): KernelNode {
  const { entity, card } = placed;
  const token = TONE_TOKEN[entity.tone ?? "neutral"];
  const iconX = card.x + (CARD_W - ICON) / 2;
  const iconY = card.y + 9;
  const icon: KernelNode[] =
    entity.kind === "person"
      ? personIcon(iconX, iconY, ICON, token)
      : entity.kind === "institution"
        ? institutionIcon(iconX, iconY, token)
        : entity.kind === "document"
          ? documentIcon(iconX, iconY, token)
          : membersRow(entity.members ?? ["neutral", "neutral", "neutral"], card);
  return {
    kind: "group",
    id: ref(`${P.entity}${entity.id}`),
    children: [
      path(roundedRect(card, 10), { fill: "fill.surface", stroke: entity.tone ? token : "line.primary", width: 2 }),
      ...icon,
      centeredText(entity.label, LABEL_SIZE, "text.primary", card.x + CARD_W / 2, card.y + 9 + ICON + 4 + (LABEL_SIZE * LINE_HEIGHT_RATIO) / 2, "bold"),
    ],
  };
}

/** 合议庭等群体：一排小人，颜色区分身份。 */
function membersRow(members: ScenarioTone[], card: Rect): KernelNode[] {
  const size = Math.min(20, (CARD_W - 16) / Math.max(1, members.length));
  const startX = card.x + (CARD_W - size * members.length) / 2;
  const y = card.y + 9 + (ICON - size) / 2;
  return members.flatMap((tone, i) => personIcon(startX + i * size, y, size, TONE_TOKEN[tone]));
}

function tagNode(tag: ScenarioTag, rect: Rect, ref: (id: string) => string): KernelNode {
  const token = TONE_TOKEN[tag.tone ?? "neutral"];
  return {
    kind: "group",
    id: ref(`${P.tag}${tag.id}`),
    children: [
      path(roundedRect(rect, rect.height / 2), { fill: "fill.soft", stroke: token, width: 1.5 }),
      centeredText(tag.text, TAG_SIZE, tag.tone && tag.tone !== "neutral" ? token : "text.primary", rect.x + rect.width / 2, rect.y + rect.height / 2),
    ],
  };
}

interface Point {
  x: number;
  y: number;
}

/** 关系的几何：同列上下连，相邻列左右连，跨列从上方拱过去。 */
function relationGeometry(from: Placed, to: Placed): { start: Point; end: Point; control?: Point } {
  const a = from.card;
  const b = to.card;
  if (from.column === to.column) {
    const down = b.y > a.y;
    return {
      start: { x: a.x + a.width / 2, y: down ? a.y + a.height : a.y },
      end: { x: b.x + b.width / 2, y: down ? b.y : b.y + b.height },
    };
  }
  if (Math.abs(from.column - to.column) === 1) {
    const right = to.column > from.column;
    return {
      start: { x: right ? a.x + a.width : a.x, y: a.y + a.height / 2 },
      end: { x: right ? b.x : b.x + b.width, y: b.y + b.height / 2 },
    };
  }
  // 从卡片顶边靠近对方的一侧出发 / 落下，避开居中的列标题。
  const right = to.column > from.column;
  const start = { x: a.x + a.width * (right ? 0.85 : 0.15), y: a.y };
  const end = { x: b.x + b.width * (right ? 0.15 : 0.85), y: b.y };
  return { start, end, control: { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - ARCH_H * 1.6 } };
}

function pointAt(g: { start: Point; end: Point; control?: Point }, t: number): Point {
  if (!g.control) return { x: g.start.x + (g.end.x - g.start.x) * t, y: g.start.y + (g.end.y - g.start.y) * t };
  const u = 1 - t;
  return {
    x: u * u * g.start.x + 2 * u * t * g.control.x + t * t * g.end.x,
    y: u * u * g.start.y + 2 * u * t * g.control.y + t * t * g.end.y,
  };
}

function segmentPath(g: { start: Point; end: Point; control?: Point }, t0: number, t1: number): string {
  const steps = g.control ? 16 : 1;
  const points = Array.from({ length: steps + 1 }, (_, i) => pointAt(g, t0 + ((t1 - t0) * i) / steps));
  return points.map((pt, i) => `${i === 0 ? "M" : "L"}${round(pt.x)} ${round(pt.y)}`).join(" ");
}

function arrowHead(tip: Point, from: Point, token: string): KernelNode {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const size = 10;
  const left = { x: tip.x - ux * size - uy * size * 0.55, y: tip.y - uy * size + ux * size * 0.55 };
  const right = { x: tip.x - ux * size + uy * size * 0.55, y: tip.y - uy * size - ux * size * 0.55 };
  return path(`M${round(tip.x)} ${round(tip.y)} L${round(left.x)} ${round(left.y)} L${round(right.x)} ${round(right.y)} Z`, { fill: token });
}

function relationNode(relation: ScenarioRelation, from: Placed, to: Placed, ref: (id: string) => string): KernelNode {
  const g = relationGeometry(from, to);
  const token = TONE_TOKEN[relation.tone ?? (relation.blocked ? "error" : "neutral")];
  const mid = pointAt(g, 0.5);
  const beforeTip = pointAt(g, 0.96);
  const children: KernelNode[] = [];
  if (relation.blocked) {
    // 画到一半被横杠挡住；后半段淡化成虚线。
    children.push(path(segmentPath(g, 0, 0.5), { stroke: token, width: 2.5 }));
    children.push(path(segmentPath(g, 0.5, 1), { stroke: "line.primary", width: 1.5, dash: [5, 5] }));
    const before = pointAt(g, 0.45);
    const dx = mid.x - before.x;
    const dy = mid.y - before.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 14;
    const ny = (dx / len) * 14;
    children.push(path(`M${round(mid.x + nx)} ${round(mid.y + ny)} L${round(mid.x - nx)} ${round(mid.y - ny)}`, { stroke: token, width: 5 }));
  } else {
    children.push(path(segmentPath(g, 0, 1), { stroke: token, width: 2.5 }));
    children.push(arrowHead(g.end, beforeTip, token));
  }
  if (relation.label) {
    const width = textWidth(relation.label, TAG_SIZE) + 14;
    // 被拦住的标签放在横杠上方，免得盖住横杠。
    const cy = relation.blocked ? mid.y - TAG_H / 2 - 16 : mid.y;
    const rect = { x: mid.x - width / 2, y: cy - TAG_H / 2, width, height: TAG_H };
    children.push(path(roundedRect(rect, TAG_H / 2), { fill: "canvas.background" }));
    children.push(centeredText(relation.label, TAG_SIZE, relation.tone || relation.blocked ? token : "text.secondary", mid.x, cy));
  }
  return { kind: "group", id: ref(`${P.relation}${relation.id}`), children };
}

function markNode(mark: ScenarioMark, placed: Placed, ref: (id: string) => string): KernelNode {
  const c = placed.card;
  if (mark.kind === "cross") {
    const inset = 14;
    const d = `M${c.x + inset} ${c.y + inset} L${c.x + c.width - inset} ${c.y + c.height - inset} M${c.x + c.width - inset} ${c.y + inset} L${c.x + inset} ${c.y + c.height - inset}`;
    return { kind: "group", id: ref(`${P.mark}${mark.id}`), children: [path(d, { stroke: "accent.error", width: 5 })] };
  }
  const x = c.x + c.width - 14;
  const y = c.y - 10;
  const d = `M${round(x)} ${round(y + 12)} L${round(x + 9)} ${round(y + 21)} L${round(x + 26)} ${round(y)}`;
  return { kind: "group", id: ref(`${P.mark}${mark.id}`), children: [path(d, { stroke: "accent.success", width: 5 })] };
}

export function scenarioRecipe(type = "scenario"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: scenarioPropsSchema,
    editor: scenarioEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.none",
    rendererCapabilities: ["renderer.web", "path", "text", "group", "transform", "stroke.dash"],
    semanticCategory: "diagram",
    implements: ["visual.scenario"],

    measure(props) {
      const layout = layoutScenario(props as ScenarioProps);
      return { width: layout.width, height: layout.height };
    },

    parts(props) {
      return scenarioPartNames(props as ScenarioProps).map((name) => ({ name }));
    },

    expand(props, ctx) {
      const p = props as ScenarioProps;
      const layout = layoutScenario(p);
      const ref = (id: string) => ctx.ref(id);
      const children: KernelNode[] = [];
      if (layout.progress) {
        const { x, y, width, height, text: label } = layout.progress;
        children.push(at(x, y, path(roundedRect({ x: 0, y: 0, width, height }, height / 2), { fill: "fill.soft" })));
        children.push(at(x + PROGRESS_PAD_X, y + PROGRESS_PAD_Y, text(label, PROGRESS_SIZE, "text.secondary", "bold")));
      }
      for (const { column, x, y } of layout.titles) {
        children.push({ kind: "group", id: ref(`${P.column}${column.id}`), children: [centeredText(column.title!, TITLE_SIZE, "text.secondary", x + CARD_W / 2, y + (TITLE_SIZE * LINE_HEIGHT_RATIO) / 2)] });
      }
      // 关系画在卡片下面（箭头从卡片边缘出发，不被盖住）。
      for (const relation of p.relations ?? []) {
        const from = layout.placed.get(relation.from);
        const to = layout.placed.get(relation.to);
        if (from && to) children.push(relationNode(relation, from, to, ref));
      }
      for (const placed of layout.placed.values()) {
        children.push(entityNode(placed, ref));
        for (const { tag, rect } of placed.tags) children.push(tagNode(tag, rect, ref));
      }
      for (const mark of p.marks ?? []) {
        const placed = layout.placed.get(mark.entity);
        if (placed) children.push(markNode(mark, placed, ref));
      }
      return { kind: "group", id: ref("root"), children };
    },
  });
}
