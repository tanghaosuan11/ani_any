import { z } from "zod";
import type { ComponentEditorSpec, ComponentRecipe, KernelNode } from "@aniany/contracts";
import { TEXT_TOKEN_SIZE, breakLines, measureText } from "@aniany/core";
import { defineComponent } from "./define-component";

/**
 * 「要点 / 步骤」组件：把一个 beat 的多句讲解排成带编号的卡片。
 * 纯数据 + 纯展开，不引入坐标到上游。
 *
 * implements: visual.steps（由 composition 按能力选中）。
 */

interface StepsProps {
  title?: string;
  items?: string[];
  /** 要点卡放进带底色 / 阴影的容器。 */
  panel?: boolean;
}

const stepsPropsSchema = z
  .object({
    title: z.string().optional(),
    items: z.array(z.string()).optional(),
    panel: z.boolean().optional(),
  })
  .passthrough();

const stepsEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.steps.title",
  defaults: { title: "Steps", items: ["First", "Second"] },
  fields: [
    { path: "/title", labelKey: "editor.field.title", control: "text" },
    { path: "/items", labelKey: "editor.field.items", control: "list", itemControl: "multiline" },
  ],
};

/** 字号走文本 token（与纯文本组件同一套），渲染与测量都按 token 取值，不写死像素。 */
const TITLE_TOKEN = "text.title";
const BODY_TOKEN = "text.body";
const BADGE_TOKEN = "text.small";
const TITLE_FONT_SIZE = TEXT_TOKEN_SIZE[TITLE_TOKEN]!;
const BODY_FONT_SIZE = TEXT_TOKEN_SIZE[BODY_TOKEN]!;
const BADGE_FONT_SIZE = TEXT_TOKEN_SIZE[BADGE_TOKEN]!;
const BADGE_SIZE = 26;
const BADGE_GAP = 12;
const TEXT_INDENT = BADGE_SIZE + BADGE_GAP;
const ITEM_GAP = 12;
const TITLE_BAR_WIDTH = 4;
const TITLE_BAR_GAP = 12;
const TITLE_GAP = 16;
const PADDING = 10;
const PANEL_PAD = 28;
const STEPS_MAX_WIDTH = 1000;

function titleHeight(title: string | undefined): number {
  return title ? Math.round(TITLE_FONT_SIZE * 1.4) + TITLE_GAP : 0;
}

function bodyLineHeight(): number {
  return Math.round(BODY_FONT_SIZE * 1.5);
}

/** 条目按换行宽度折行；编号在组内，续行与正文左边缘对齐。 */
function itemRows(item: string, maxWidth: number | undefined, pad: number): string[] {
  const available = maxWidth === undefined ? undefined : maxWidth - TEXT_INDENT - pad * 2;
  if (available === undefined) return [item];
  const lines = breakLines(item, { fontSize: BODY_FONT_SIZE, maxWidth: Math.max(0, available) });
  return lines.length > 0 ? lines.map((line) => line.text) : [item];
}

interface StepsLayout {
  items: string[];
  rows: string[][];
  lineHeight: number;
  pad: number;
  width: number;
  height: number;
}

function layoutSteps(p: StepsProps, maxWidth: number | undefined): StepsLayout {
  const items = p.items ?? [];
  const lineHeight = bodyLineHeight();
  const pad = p.panel ? PANEL_PAD : PADDING;
  const limit = p.panel ? Math.min(maxWidth ?? STEPS_MAX_WIDTH, STEPS_MAX_WIDTH) : maxWidth;
  const rows = items.map((item) => itemRows(item, limit, pad));
  const maxText = Math.max(
    p.title ? measureText(p.title, { fontSize: TITLE_FONT_SIZE }).width + TITLE_BAR_WIDTH + TITLE_BAR_GAP : 0,
    ...rows.flat().map((row) => TEXT_INDENT + measureText(row, { fontSize: BODY_FONT_SIZE }).width)
  );
  const rowCount = rows.reduce((sum, lines) => sum + lines.length, 0);
  return {
    items,
    rows,
    lineHeight,
    pad,
    width: Math.max(160, Math.ceil(maxText) + pad * 2),
    height: Math.max(
      48,
      titleHeight(p.title) + rowCount * lineHeight + Math.max(0, items.length - 1) * ITEM_GAP + pad * 2
    ),
  };
}

export function stepsRecipe(type = "steps"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: stepsPropsSchema,
    editor: stepsEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "text", "group", "transform"],
    semanticCategory: "steps",
    implements: ["visual.steps"],

    measure(props, ctx) {
      const layout = layoutSteps(props as StepsProps, ctx?.maxWidth);
      return { width: layout.width, height: layout.height };
    },

    parts(props) {
      return ((props as StepsProps).items ?? []).map((_, index) => ({ name: `item-${index}`, enter: "fade" as const }));
    },

    expand(props, ctx) {
      const p = props as StepsProps;
      const layout = layoutSteps(p, ctx.maxWidth);
      const children: KernelNode[] = [];

      if (p.title) {
        children.push({
          kind: "transform",
          matrix: { a: 1, b: 0, c: 0, d: 1, e: layout.pad, f: layout.pad + Math.round((TITLE_FONT_SIZE * 1.4 - 18) / 2) },
          child: {
            kind: "leaf",
            id: ctx.ref("title-bar"),
            shape: { kind: "rect", size: { width: TITLE_BAR_WIDTH, height: 18 }, corner: 2 },
            paint: [{ kind: "fill", token: "accent.primary" }],
          },
        });
        children.push({
          kind: "transform",
          matrix: { a: 1, b: 0, c: 0, d: 1, e: layout.pad + TITLE_BAR_WIDTH + TITLE_BAR_GAP, f: layout.pad },
          child: {
            kind: "leaf",
            id: ctx.ref("title"),
            shape: { kind: "text", runs: [{ text: p.title }], style: { token: TITLE_TOKEN, weight: "bold" } },
            paint: [{ kind: "fill", token: "accent.primary" }],
          },
        });
      }

      const textLeaf = (id: string, text: string): KernelNode => ({
        kind: "leaf",
        id,
        shape: { kind: "text", runs: [{ text }], style: { token: BODY_TOKEN } },
        paint: [{ kind: "fill", token: "text.primary" }],
      });
      let y = layout.pad + titleHeight(p.title);
      const centers: number[] = [];
      const itemGroups: KernelNode[] = [];
      layout.items.forEach((_, index) => {
        const rows = layout.rows[index]!;
        const badgeTop = Math.round((layout.lineHeight - BADGE_SIZE) / 2);
        const number = String(index + 1);
        const numberWidth = measureText(number, { fontSize: BADGE_FONT_SIZE }).width;
        centers.push(y + badgeTop + BADGE_SIZE / 2);
        itemGroups.push({
          kind: "group",
          id: ctx.ref(`item-${index}`),
          children: [
            {
              kind: "transform",
              matrix: { a: 1, b: 0, c: 0, d: 1, e: layout.pad, f: y + badgeTop },
              child: {
                kind: "leaf",
                id: ctx.ref(`item-${index}-badge`),
                shape: { kind: "ellipse", size: { width: BADGE_SIZE, height: BADGE_SIZE } },
                paint: [{ kind: "fill", token: "accent.primarySoft" }],
              },
            },
            {
              kind: "transform",
              matrix: { a: 1, b: 0, c: 0, d: 1, e: layout.pad + Math.round((BADGE_SIZE - numberWidth) / 2), f: y + badgeTop + 4 },
              child: {
                kind: "leaf",
                id: ctx.ref(`item-${index}-number`),
                shape: { kind: "text", runs: [{ text: number }], style: { token: BADGE_TOKEN, weight: "bold" } },
                paint: [{ kind: "fill", token: "accent.primary" }],
              },
            },
            ...rows.map((row, lineIndex) => ({
              kind: "transform" as const,
              matrix: { a: 1, b: 0, c: 0, d: 1, e: layout.pad + TEXT_INDENT, f: y + lineIndex * layout.lineHeight },
              child: textLeaf(ctx.ref(`item-${index}-line-${lineIndex}`), row),
            })),
          ],
        });
        y += rows.length * layout.lineHeight + (index < layout.items.length - 1 ? ITEM_GAP : 0);
      });
      const rail = centers.slice(0, -1).flatMap((center, index) => {
        const start = center + BADGE_SIZE / 2 + 5;
        const end = centers[index + 1]! - BADGE_SIZE / 2 - 5;
        if (end <= start) return [];
        return [{
          kind: "transform" as const,
          matrix: { a: 1, b: 0, c: 0, d: 1, e: layout.pad + BADGE_SIZE / 2 - 1, f: start },
          child: {
            kind: "leaf" as const,
            shape: { kind: "rect" as const, size: { width: 2, height: end - start }, corner: 1 },
            paint: [{ kind: "fill" as const, token: "line.primary" }],
          },
        }];
      });
      children.push(...rail, ...itemGroups);

      const panel: KernelNode[] = p.panel
        ? [{
            kind: "leaf",
            shape: { kind: "rect", size: { width: layout.width, height: layout.height }, corner: 16 },
            paint: [
              { kind: "fill", token: "fill.surface" },
              { kind: "stroke", token: "line.primary" },
              { kind: "shadow", token: "shadow.card" },
            ],
          }]
        : [];
      return { kind: "group", id: ctx.ref("root"), children: [...panel, ...children] };
    },
  });
}
