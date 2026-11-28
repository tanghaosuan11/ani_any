import { z } from "zod";
import type { ComponentEditorSpec, ComponentRecipe, KernelNode, Rect } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, breakLines, spanRects, type BrokenLine } from "@aniany/core";
import { defineComponent } from "./define-component";
import { TextStylePropsSchema, colorTokenOfText, fontSizeOfText, type TextStyleProps } from "./text-style";

/**
 * 题板组件（implements visual.board）：把原题按块（题干、各选项）逐段排版，并暴露可寻址子部件的位置框。
 *
 * - 每块独立成段、按布局给出的换行宽度断行；块与块之间留半行间距。
 * - 子部件 = 每个块（整段）+ props.marks 声明的块内字符区间；位置框由 measure 给出（相对组件左上角），
 *   与 expand 用同一份排版结果计算，标注据此贴合文字。
 * - 位置框是「字面框」（每行文字的 em 框：高 = 字号，在行格内垂直居中）；
 *   文字叶子显式设置行高，保证渲染位置与这里的计算一致。
 * - 只处理块与字符区间；区间由 composition 从锚点换算。
 */

/** 与段落组件一致的留白（宽 +24、高 +8）。 */
const PAD_X = 24;
const PAD_Y = 8;
/** 块间距（行高的倍数）。 */
const BLOCK_GAP_RATIO = 0.75;

export interface BoardBlock {
  id: string;
  text: string;
}

/** 块内字符区间（相对块文本，end 不含）。 */
export interface BoardMark {
  id: string;
  block: string;
  start: number;
  end: number;
}

export interface BoardProps extends Pick<TextStyleProps, "styleToken" | "fontSize" | "colorToken"> {
  blocks?: BoardBlock[];
  marks?: BoardMark[];
  /** 带底板（卡片底色 + 描边）：放进浮层时用，压在画面上也读得清。 */
  panel?: boolean;
}

/** 底板内边距与圆角（与知识卡片一致）。 */
const PANEL_PAD = 36;
/** 有勾 / 叉时，左侧再留出标记的位置，避免标记贴到卡片边缘。 */
const MARK_GUTTER = 24;
const PANEL_CORNER = 16;

const boardBlockSchema = z.object({ id: z.string(), text: z.string() });
const boardMarkSchema = z.object({ id: z.string(), block: z.string(), start: z.number(), end: z.number() });

const boardPropsSchema = TextStylePropsSchema.extend({
  blocks: z.array(boardBlockSchema).optional(),
  marks: z.array(boardMarkSchema).optional(),
  panel: z.boolean().optional(),
}).passthrough();

const boardSampleBlocks = [
  { id: "stem", text: "Sample question" },
  { id: "a", text: "A. First option" },
];

const boardEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.board.title",
  defaults: { blocks: boardSampleBlocks, panel: false, styleToken: "text.body", colorToken: "ui.ink.900" },
  presets: [
    {
      id: "board.plain",
      labelKey: "editor.preset.board.plain",
      props: { blocks: boardSampleBlocks, panel: false, styleToken: "text.body", colorToken: "ui.ink.900" },
    },
    {
      id: "board.panel",
      labelKey: "editor.preset.board.panel",
      props: { blocks: boardSampleBlocks, panel: true, styleToken: "text.body", colorToken: "ui.ink.900" },
    },
  ],
  fields: [
    {
      path: "/blocks",
      labelKey: "editor.field.blocks",
      control: "list",
      fields: [
        { path: "/id", labelKey: "editor.field.id", control: "text", required: true },
        { path: "/text", labelKey: "editor.field.text", control: "multiline", required: true },
      ],
    },
    {
      path: "/marks",
      labelKey: "editor.field.marks",
      control: "list",
      advanced: true,
      fields: [
        { path: "/id", labelKey: "editor.field.id", control: "text", required: true },
        { path: "/block", labelKey: "editor.field.block", control: "text", required: true },
        { path: "/start", labelKey: "editor.field.start", control: "number", required: true },
        { path: "/end", labelKey: "editor.field.end", control: "number", required: true },
      ],
    },
    { path: "/panel", labelKey: "editor.field.panel", control: "toggle" },
    { path: "/styleToken", labelKey: "editor.field.styleToken", control: "token", tokenKind: "style" },
    { path: "/colorToken", labelKey: "editor.field.colorToken", control: "token", tokenKind: "color" },
    { path: "/fontSize", labelKey: "editor.field.fontSize", control: "number", min: 1, advanced: true },
  ],
};

interface LaidBlock {
  block: BoardBlock;
  lines: BrokenLine[];
  /** 块顶部相对组件的纵向位置。 */
  top: number;
}

interface BoardLayout {
  fontSize: number;
  lineHeight: number;
  blocks: LaidBlock[];
  /** 底板内边距（无底板为 0）：块与子部件都向内偏移这么多。 */
  pad: number;
  width: number;
  height: number;
  /** 有底板且多块时，题干与选项之间的细分隔线。 */
  dividerY?: number;
}

/** 测量与展开共用的排版：同一换行宽度 → 同样的行与位置。 */
function layoutBoard(p: BoardProps, maxWidth: number | undefined): BoardLayout {
  const fontSize = fontSizeOfText(p);
  const lineHeight = Math.round(fontSize * LINE_HEIGHT_RATIO);
  const gap = Math.round(lineHeight * BLOCK_GAP_RATIO);
  const pad = p.panel ? PANEL_PAD + (p.marks && p.marks.length > 0 ? MARK_GUTTER : 0) : 0;
  const wrap = maxWidth !== undefined ? { maxWidth: Math.max(0, maxWidth - PAD_X - pad * 2) } : {};
  let top = pad;
  let width = 0;
  let dividerY: number | undefined;
  const blocks = (p.blocks ?? []).map((block, index) => {
    const broken = breakLines(block.text, { fontSize, ...wrap });
    const lines = broken.length > 0 ? broken : [{ text: block.text, start: 0, end: block.text.length, width: 0 }];
    if (index > 0) top += gap;
    const laid = { block, lines, top };
    top += lines.length * lineHeight;
    if (p.panel && index === 0 && p.blocks && p.blocks.length > 1) dividerY = top + Math.round(gap / 2);
    width = Math.max(width, ...lines.map((line) => line.width));
    return laid;
  });
  return { fontSize, lineHeight, blocks, pad, width: width + PAD_X + pad * 2, height: top + PAD_Y + pad, ...(dividerY !== undefined ? { dividerY } : {}) };
}

function partRects(layout: BoardLayout, p: BoardProps): Record<string, Rect[]> {
  const parts: Record<string, Rect[]> = {};
  const byId = new Map(layout.blocks.map((laid) => [laid.block.id, laid]));
  const glyphTop = (layout.lineHeight - layout.fontSize) / 2;
  const rectsOf = (laid: LaidBlock, start: number, end: number): Rect[] =>
    spanRects(laid.lines, { start, end }, { fontSize: layout.fontSize, lineHeight: layout.lineHeight }).map((r) => ({
      ...r,
      x: r.x + layout.pad,
      y: r.y + laid.top + glyphTop,
      height: layout.fontSize,
    }));
  for (const laid of layout.blocks) parts[laid.block.id] = rectsOf(laid, 0, laid.block.text.length);
  for (const mark of p.marks ?? []) {
    const laid = byId.get(mark.block);
    if (laid) parts[mark.id] = rectsOf(laid, mark.start, mark.end);
  }
  return parts;
}

export function boardRecipe(type = "board"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: boardPropsSchema,
    editor: boardEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "text", "group", "transform", "rect"],
    semanticCategory: "text",
    implements: ["visual.board"],

    measure(props, ctx) {
      const p = props as BoardProps;
      const layout = layoutBoard(p, ctx?.maxWidth);
      return { width: layout.width, height: layout.height, parts: partRects(layout, p) };
    },

    parts(props) {
      const p = props as BoardProps;
      return [...(p.blocks ?? []).map((b) => b.id), ...(p.marks ?? []).map((m) => m.id)].map((name) => ({ name }));
    },

    expand(props, ctx) {
      const p = props as BoardProps;
      const layout = layoutBoard(p, ctx.maxWidth);
      const colorToken = colorTokenOfText(p, "text.primary");
      const style = {
        ...(typeof p.styleToken === "string" ? { token: p.styleToken } : {}),
        ...(typeof p.fontSize === "number" ? { fontSize: p.fontSize } : {}),
        // 行高 = 排版用的行格高度（倍数），保证渲染出的字面位置与 parts 一致。
        lineHeight: layout.lineHeight / layout.fontSize,
      };
      const children: KernelNode[] = layout.blocks.flatMap((laid) =>
        laid.lines.map((line, index) => ({
          kind: "transform" as const,
          matrix: { a: 1, b: 0, c: 0, d: 1, e: layout.pad, f: laid.top + index * layout.lineHeight },
          child: {
            kind: "leaf" as const,
            id: ctx.ref(`${laid.block.id}-line-${index}`),
            shape: { kind: "text" as const, runs: [{ text: line.text }], style },
            paint: [{ kind: "fill" as const, token: colorToken }],
          },
        }))
      );
      const panel: KernelNode[] = p.panel
        ? [{
            kind: "leaf",
            shape: { kind: "rect", size: { width: layout.width, height: layout.height }, corner: PANEL_CORNER },
            paint: [{ kind: "fill", token: "fill.surface" }, { kind: "stroke", token: "line.primary" }, { kind: "shadow", token: "shadow.card" }],
          }]
        : [];
      const divider: KernelNode[] = layout.dividerY !== undefined
        ? [{
            kind: "transform",
            matrix: { a: 1, b: 0, c: 0, d: 1, e: layout.pad, f: layout.dividerY },
            child: {
              kind: "leaf",
              shape: { kind: "rect", size: { width: Math.max(0, layout.width - layout.pad * 2 - PAD_X), height: 1 }, corner: 0 },
              paint: [{ kind: "fill", token: "line.primary" }],
            },
          }]
        : [];
      return { kind: "group", id: ctx.ref("root"), children: [...panel, ...divider, ...children] };
    },
  });
}
