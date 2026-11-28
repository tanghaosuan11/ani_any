import type { ComponentEditorSpec, ComponentRecipe, KernelNode, ObjectItem, ObjectSceneProps, Rect } from "@aniany/contracts";
import { ObjectScenePropsSchema, objectPartOf } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TYPE_SCALE, breakLines, measureText } from "@aniany/core";
import { defineComponent } from "./define-component";

export type { ObjectSceneProps } from "@aniany/contracts";

/** 通用卡片 / 物体场景（implements visual.objects）：行或列排卡片，可选一层关系箭头。 */

const MIN_W = 180;
const MAX_W = 420;
const PAD = 14;
const GAP = 20;
const TITLE_GAP = 10;
const TITLE_BAR_WIDTH = 4;
const TITLE_BAR_GAP = 12;
const ITEM_GAP = 6;
const LABEL_SIZE = TYPE_SCALE.body;
const DETAIL_SIZE = TYPE_SCALE.label;
const TITLE_SIZE = TYPE_SCALE.subtitle;
const LINE_H = LABEL_SIZE * LINE_HEIGHT_RATIO;
const DETAIL_H = DETAIL_SIZE * 1.25;
const round = (n: number) => Math.round(n * 10) / 10;
const widthOf = (text: string, size: number) => measureText(text, { fontSize: size }).width;

interface ToneStyle {
  fill: string;
  stroke: string;
  text: string;
}

const TONE: Record<NonNullable<ObjectItem["tone"]>, ToneStyle> = {
  neutral: { fill: "ui.paper.surface", stroke: "ui.line.soft", text: "ui.ink.900" },
  primary: { fill: "ui.accent.tint", stroke: "ui.accent.base", text: "ui.ink.900" },
  success: { fill: "ui.status.successTint", stroke: "ui.status.success", text: "ui.ink.900" },
  warn: { fill: "ui.status.warnTint", stroke: "ui.status.warn", text: "ui.ink.900" },
  error: { fill: "ui.status.errorTint", stroke: "ui.status.error", text: "ui.ink.900" },
};

interface PlacedItem {
  item: ObjectItem;
  box: Rect;
  lines: string[];
  detailLines: string[];
}

interface ObjectLayout {
  width: number;
  height: number;
  placed: Map<string, PlacedItem>;
}

function itemSize(item: ObjectItem): { width: number; height: number; lines: string[]; detailLines: string[] } {
  const natural = Math.max(widthOf(item.label, LABEL_SIZE), item.detail ? widthOf(item.detail, DETAIL_SIZE) : 0) + PAD * 2;
  const width = Math.max(MIN_W, Math.min(MAX_W, natural));
  const textWidth = Math.max(1, width - PAD * 2);
  const lines = breakLines(item.label, { fontSize: LABEL_SIZE, maxWidth: textWidth }).map((line) => line.text);
  const detailLines = item.detail
    ? breakLines(item.detail, { fontSize: DETAIL_SIZE, maxWidth: textWidth }).map((line) => line.text)
    : [];
  const height = PAD * 2 + lines.length * LINE_H + (detailLines.length > 0 ? ITEM_GAP + detailLines.length * DETAIL_H : 0);
  return { width, height: Math.round(height), lines, detailLines };
}

function layoutObjects(props: ObjectSceneProps): ObjectLayout {
  const placed = new Map<string, PlacedItem>();
  const sizes = new Map(props.items.map((item) => [item.id, itemSize(item)] as const));
  const titleHeight = props.title ? TITLE_SIZE * LINE_HEIGHT_RATIO + TITLE_GAP : 0;
  const titleWidth = props.title ? widthOf(props.title, TITLE_SIZE) + TITLE_BAR_WIDTH + TITLE_BAR_GAP : 0;
  let x = 0;
  let y = titleHeight;
  let width = 0;
  if (props.layout === "row") {
    const maxHeight = Math.max(...props.items.map((item) => sizes.get(item.id)!.height));
    for (const item of props.items) {
      const size = sizes.get(item.id)!;
      placed.set(item.id, {
        item,
        box: { x, y: titleHeight + (maxHeight - size.height) / 2, width: size.width, height: size.height },
        lines: size.lines,
        detailLines: size.detailLines,
      });
      x += size.width + GAP;
      width = x - GAP;
    }
    y = titleHeight + maxHeight;
  } else {
    for (const item of props.items) {
      const size = sizes.get(item.id)!;
      placed.set(item.id, { item, box: { x: 0, y, width: size.width, height: size.height }, lines: size.lines, detailLines: size.detailLines });
      width = Math.max(width, size.width);
      y += size.height + GAP;
    }
    y -= GAP;
  }
  return { width: Math.max(width, titleWidth), height: Math.max(0, y), placed };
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

function textAt(content: string, x: number, y: number, size: number, token: string, weight?: "bold"): KernelNode {
  return {
    kind: "transform",
    matrix: { a: 1, b: 0, c: 0, d: 1, e: round(x), f: round(y) },
    child: {
      kind: "leaf",
      shape: { kind: "text", runs: [{ text: content }], style: { fontSize: size, lineHeight: LINE_HEIGHT_RATIO, ...(weight ? { weight } : {}) } },
      paint: [{ kind: "fill", token }],
    },
  };
}

function itemKernel(placed: PlacedItem, ref: (id: string) => string): KernelNode {
  const { item, box, lines, detailLines } = placed;
  const tone = TONE[item.tone ?? "neutral"];
  const children: KernelNode[] = [
    {
      kind: "leaf",
      shape: { kind: "rect", size: { width: box.width, height: box.height }, corner: item.kind === "object" ? 24 : 12 },
      paint: [
        { kind: "fill", token: tone.fill },
        { kind: "stroke", token: tone.stroke },
        { kind: "shadow", token: "shadow.card" },
      ],
    },
  ];
  lines.forEach((line, i) => {
    children.push(textAt(line, PAD + (box.width - PAD * 2 - widthOf(line, LABEL_SIZE)) / 2, PAD + i * LINE_H, LABEL_SIZE, tone.text, "bold"));
  });
  const detailTop = PAD + lines.length * LINE_H + ITEM_GAP;
  detailLines.forEach((line, i) => {
    children.push(textAt(line, PAD, detailTop + i * DETAIL_H, DETAIL_SIZE, "text.secondary"));
  });
  return {
    kind: "transform",
    matrix: { a: 1, b: 0, c: 0, d: 1, e: round(box.x), f: round(box.y) },
    child: { kind: "group", id: ref(objectPartOf("item", item.id)), children },
  };
}

function relationKernel(
  relation: NonNullable<ObjectSceneProps["relations"]>[number],
  from: PlacedItem,
  to: PlacedItem,
  ref: (id: string) => string
): KernelNode {
  const a = { x: from.box.x + from.box.width / 2, y: from.box.y + from.box.height / 2 };
  const b = { x: to.box.x + to.box.width / 2, y: to.box.y + to.box.height / 2 };
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const start = horizontal
    ? { x: a.x + Math.sign(b.x - a.x) * (from.box.width / 2 + 2), y: a.y }
    : { x: a.x, y: a.y + Math.sign(b.y - a.y) * (from.box.height / 2 + 2) };
  const end = horizontal
    ? { x: b.x - Math.sign(b.x - a.x) * (to.box.width / 2 + 2), y: b.y }
    : { x: b.x, y: b.y - Math.sign(b.y - a.y) * (to.box.height / 2 + 2) };
  const blocked = relation.kind === "blocked";
  const stroke = blocked ? "ui.status.error" : "ui.line.strong";
  const dash = blocked ? [8, 6] : undefined;
  const children: KernelNode[] = [
    path(`M${round(start.x)} ${round(start.y)} L${round(end.x)} ${round(end.y)}`, { stroke, width: 2, ...(dash ? { dash } : {}) }),
  ];
  if (relation.kind !== "line") {
    const back = horizontal ? 8 : 8;
    const wing = 5;
    const dirX = Math.sign(end.x - start.x);
    const dirY = Math.sign(end.y - start.y);
    const d = horizontal
      ? `M${round(end.x - dirX * back)} ${round(end.y - wing)} L${round(end.x)} ${round(end.y)} L${round(end.x - dirX * back)} ${round(end.y + wing)}`
      : `M${round(end.x - wing)} ${round(end.y - dirY * back)} L${round(end.x)} ${round(end.y)} L${round(end.x + wing)} ${round(end.y - dirY * back)}`;
    children.push(path(d, { stroke, width: 2 }));
  }
  if (blocked) {
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const r = 7;
    children.push(path(`M${round(mid.x - r)} ${round(mid.y - r)} L${round(mid.x + r)} ${round(mid.y + r)} M${round(mid.x + r)} ${round(mid.y - r)} L${round(mid.x - r)} ${round(mid.y + r)}`, { stroke: "ui.status.error", width: 3 }));
  }
  if (relation.label) {
    children.push(textAt(relation.label, (start.x + end.x) / 2 - widthOf(relation.label, DETAIL_SIZE) / 2, (start.y + end.y) / 2 - DETAIL_H - 4, DETAIL_SIZE, "text.secondary"));
  }
  return { kind: "group", id: ref(objectPartOf("relation", relation.id)), children };
}

const objectsEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.objects.title",
  defaults: {
    title: "Object scene",
    layout: "row",
    items: [
      { id: "a", kind: "card", label: "Card A", detail: "One sentence" },
      { id: "b", kind: "object", label: "Object B" },
    ],
  },
  fields: [
    { path: "/title", labelKey: "editor.field.title", control: "text" },
    { path: "/layout", labelKey: "editor.field.layout", control: "select", options: [{ value: "row", labelKey: "editor.option.layout.row" }, { value: "column", labelKey: "editor.option.layout.column" }] },
    { path: "/items", labelKey: "editor.field.items", control: "list" },
    { path: "/relations", labelKey: "editor.field.relations", control: "list", advanced: true },
  ],
};

export function objectsRecipe(type = "objects"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: ObjectScenePropsSchema,
    editor: objectsEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "rect", "text", "group", "transform", "path"],
    semanticCategory: "objects",
    implements: ["visual.objects"],

    measure(props) {
      const layout = layoutObjects(props as ObjectSceneProps);
      return { width: layout.width, height: layout.height };
    },

    parts(props) {
      const scene = props as ObjectSceneProps;
      const parts: Array<{ name: string; dependsOn?: string[]; enter?: "pop" | "draw" | "fade" }> = [];
      if (scene.title) parts.push({ name: "title", enter: "fade" });
      for (const item of scene.items) parts.push({ name: objectPartOf("item", item.id), enter: "pop" });
      for (const relation of scene.relations ?? []) {
        parts.push({
          name: objectPartOf("relation", relation.id),
          dependsOn: [objectPartOf("item", relation.from), objectPartOf("item", relation.to)],
          enter: "draw",
        });
      }
      return parts;
    },

    expand(props, ctx) {
      const scene = props as ObjectSceneProps;
      const layout = layoutObjects(scene);
      const children: KernelNode[] = [];
      if (scene.title) {
        children.push({
          kind: "group",
          id: ctx.ref("title"),
          children: [
            {
              kind: "transform",
              matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 8 },
              child: {
                kind: "leaf",
                shape: { kind: "rect", size: { width: TITLE_BAR_WIDTH, height: 18 }, corner: 2 },
                paint: [{ kind: "fill", token: "accent.primary" }],
              },
            },
            textAt(scene.title, TITLE_BAR_WIDTH + TITLE_BAR_GAP, 0, TITLE_SIZE, "ui.ink.900", "bold"),
          ],
        });
      }
      for (const relation of scene.relations ?? []) {
        const from = layout.placed.get(relation.from);
        const to = layout.placed.get(relation.to);
        if (from && to) children.push(relationKernel(relation, from, to, ctx.ref));
      }
      for (const placed of layout.placed.values()) children.push(itemKernel(placed, ctx.ref));
      return { kind: "group", id: ctx.ref("root"), children };
    },
  });
}
