import { z } from "zod";
import type { ComponentEditorSpec, ComponentRecipe, KernelNode } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, breakLines, measureText, type BrokenLine } from "@aniany/core";
import { defineComponent } from "./define-component";
import { TextStylePropsSchema, colorTokenOfText, fontSizeOfText, textStyleOf, type TextStyleProps } from "./text-style";

/**
 * 段落组件（implements visual.text）：按布局给出的换行宽度断行，每行一个文本叶子。
 *
 * - 单行时与 contracts 的 textRecipe 输出一致（单个叶子、样式与留白相同）；
 *   放不下时折成多行（group + 每行一个 transform 定位的叶子）。
 * - 断行用 core 的 breakLines（实测字宽表 + 避头避尾），测量与展开用同一换行宽度，结果一致。
 * - 给出 sentences 时按句拆成可独立出现的组；行内跨句的位置按已测量宽度错开，断行结果不变。
 */

/** 与编译期文本测量一致的留白（宽 +24、高 +8）。 */
const PAD_X = 24;
const PAD_Y = 8;

/** 叙述卡：卡片宽度上限与内边距（基准画布单位，随版式统一缩放）。 */
const PANEL_MAX_WIDTH = 860;
const PANEL_DEFAULT_WIDTH = 760;
const PANEL_PAD_X = 34;
const PANEL_PAD_Y = 30;
const PANEL_BAR_WIDTH = 4;
const PANEL_BAR_GAP = 16;
const PANEL_BAR_INSET = 18;

interface ParagraphProps extends TextStyleProps {
  text?: string;
  latex?: string;
  /** 旁白分句；只用于按句分组显示，不参与测量。 */
  sentences?: string[];
  /** 叙述卡：文字放进带底色 / 阴影 / 强调条的卡片，用于纯文本幕。 */
  panel?: boolean;
}

const paragraphPropsSchema = TextStylePropsSchema.extend({
  text: z.string().optional(),
  latex: z.string().optional(),
  sentences: z.array(z.string()).optional(),
  panel: z.boolean().optional(),
}).passthrough();

const paragraphEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.text.title",
  defaults: { text: "Sample text", textRole: "body.key", styleToken: "text.body", colorToken: "ui.ink.900" },
  fields: [
    { path: "/text", labelKey: "editor.field.text", control: "multiline", required: true },
    { path: "/textRole", labelKey: "editor.field.textRole", control: "select", optionsRef: "design.textRole", advanced: true },
    { path: "/styleToken", labelKey: "editor.field.styleToken", control: "token", tokenKind: "style" },
    { path: "/colorToken", labelKey: "editor.field.colorToken", control: "token", tokenKind: "color" },
    { path: "/fontSize", labelKey: "editor.field.fontSize", control: "number", min: 1, advanced: true },
    {
      path: "/weight",
      labelKey: "editor.field.weight",
      control: "select",
      options: [
        { value: "normal", labelKey: "editor.option.weight.normal" },
        { value: "bold", labelKey: "editor.option.weight.bold" },
      ],
      advanced: true,
    },
    { path: "/divider", labelKey: "editor.field.divider", control: "toggle", advanced: true },
  ],
};

function textOf(p: ParagraphProps): string {
  return typeof p.text === "string" ? p.text : typeof p.latex === "string" ? p.latex : "";
}

function lineHeightOf(fontSize: number): number {
  return Math.round(fontSize * LINE_HEIGHT_RATIO);
}

function linesOf(p: ParagraphProps, maxWidth: number | undefined): BrokenLine[] {
  const text = textOf(p);
  const fontSize = fontSizeOfText(p);
  const lines = breakLines(text, { fontSize, ...(maxWidth !== undefined ? { maxWidth: Math.max(0, maxWidth - PAD_X) } : {}) });
  // 空文本按一行空行处理，与单行文本的测量一致。
  return lines.length > 0 ? lines : [{ text, start: 0, end: text.length, width: 0 }];
}

interface PanelLayout {
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
  lines: BrokenLine[];
  textX: number;
  textY: number;
}

function panelLayoutOf(p: ParagraphProps, maxWidth: number | undefined): PanelLayout {
  const width = Math.max(0, Math.min(PANEL_MAX_WIDTH, maxWidth ?? PANEL_DEFAULT_WIDTH));
  const innerWidth = Math.max(0, width - PANEL_PAD_X * 2 - PANEL_BAR_WIDTH - PANEL_BAR_GAP);
  const text = textOf(p);
  const fontSize = fontSizeOfText(p);
  const lines = breakLines(text, { fontSize, maxWidth: innerWidth });
  const normalized = lines.length > 0 ? lines : [{ text, start: 0, end: text.length, width: 0 }];
  const lineHeight = lineHeightOf(fontSize);
  return {
    width,
    height: normalized.length * lineHeight + PANEL_PAD_Y * 2,
    fontSize,
    lineHeight,
    lines: normalized,
    textX: PANEL_PAD_X + PANEL_BAR_WIDTH + PANEL_BAR_GAP,
    textY: PANEL_PAD_Y,
  };
}

interface SentenceSpan {
  start: number;
  end: number;
}

/**
 * 把分句映射回原文区间：按顺序查找，句末标点与句间空白归前一句。
 * 任一句在原文中找不到（分句被改写 / 截断）时返回空，退回整块文本。
 */
function sentenceSpans(text: string, sentences: readonly string[] | undefined): SentenceSpan[] {
  if (!sentences || sentences.length < 2) return [];
  const spans: SentenceSpan[] = [];
  let cursor = 0;
  for (const sentence of sentences) {
    const needle = sentence.trim();
    if (!needle) return [];
    const at = text.indexOf(needle, cursor);
    if (at < 0) return [];
    spans.push({ start: at, end: at + needle.length });
    cursor = at + needle.length;
  }
  spans[0]!.start = 0;
  for (let index = 0; index < spans.length - 1; index++) spans[index]!.end = spans[index + 1]!.start;
  spans[spans.length - 1]!.end = text.length;
  return spans;
}

function sentenceSpansOf(p: ParagraphProps): SentenceSpan[] {
  return sentenceSpans(textOf(p), p.sentences);
}

export function paragraphRecipe(type = "text"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: paragraphPropsSchema,
    editor: paragraphEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "text", "group", "transform"],
    semanticCategory: "text",
    implements: ["visual.text"],

    measure(props, ctx) {
      const p = props as ParagraphProps;
      if (p.panel) {
        const layout = panelLayoutOf(p, ctx?.maxWidth);
        return { width: layout.width, height: layout.height };
      }
      const lines = linesOf(p, ctx?.maxWidth);
      const width = Math.max(0, ...lines.map((line) => line.width));
      return { width: width + PAD_X, height: lines.length * lineHeightOf(fontSizeOfText(p)) + PAD_Y };
    },

    parts(props) {
      return sentenceSpansOf(props as ParagraphProps).map((_, index) => ({ name: `sent-${index}`, enter: "fade" as const }));
    },

    expand(props, ctx) {
      const p = props as ParagraphProps;
      const colorToken = colorTokenOfText(p, "text.primary");
      const fontSize = fontSizeOfText(p);
      const lines = linesOf(p, ctx.maxWidth);
      const leaf = (id: string, text: string, withDivider: boolean): KernelNode => {
        const style = textStyleOf(p, { divider: withDivider });
        return {
          kind: "leaf",
          id,
          shape: { kind: "text", runs: [{ text }], ...(style ? { style } : {}) },
          paint: [{ kind: "fill", token: colorToken }],
        };
      };
      if (p.panel) {
        const layout = panelLayoutOf(p, ctx.maxWidth);
        const card: KernelNode[] = [
          {
            kind: "leaf",
            id: ctx.ref("panel"),
            shape: { kind: "rect", size: { width: layout.width, height: layout.height }, corner: 16 },
            paint: [
              { kind: "fill", token: "fill.surface" },
              { kind: "stroke", token: "line.primary" },
              { kind: "shadow", token: "shadow.card" },
            ],
          },
          {
            kind: "transform",
            matrix: { a: 1, b: 0, c: 0, d: 1, e: PANEL_BAR_INSET, f: PANEL_PAD_Y },
            child: {
              kind: "leaf",
              id: ctx.ref("accent"),
              shape: { kind: "rect", size: { width: PANEL_BAR_WIDTH, height: Math.max(0, layout.height - PANEL_PAD_Y * 2) }, corner: 2 },
              paint: [{ kind: "fill", token: "accent.primary" }],
            },
          },
        ];
        const spans = sentenceSpansOf(p);
        if (spans.length >= 2) {
          const text = textOf(p);
          const groups = spans.flatMap((span, sentenceIndex): KernelNode[] => {
            const fragments = layout.lines.flatMap((line, lineIndex): KernelNode[] => {
              const start = Math.max(line.start, span.start);
              const end = Math.min(line.end, span.end);
              if (end <= start) return [];
              const fragment = text.slice(start, end);
              if (!fragment.trim()) return [];
              return [
                {
                  kind: "transform",
                  matrix: {
                    a: 1,
                    b: 0,
                    c: 0,
                    d: 1,
                    e: layout.textX + measureText(text.slice(line.start, start), { fontSize: layout.fontSize }).width,
                    f: layout.textY + lineIndex * layout.lineHeight,
                  },
                  child: leaf(ctx.ref(`sent-${sentenceIndex}-line-${lineIndex}`), fragment, sentenceIndex === spans.length - 1 && lineIndex === layout.lines.length - 1),
                },
              ];
            });
            return fragments.length > 0 ? [{ kind: "group", id: ctx.ref(`sent-${sentenceIndex}`), children: fragments }] : [];
          });
          if (groups.length >= 2) return { kind: "group", id: ctx.ref("root"), children: [...card, ...groups] };
        }
        return {
          kind: "group",
          id: ctx.ref("root"),
          children: [
            ...card,
            ...layout.lines.map((line, index) => ({
              kind: "transform" as const,
              matrix: { a: 1, b: 0, c: 0, d: 1, e: layout.textX, f: layout.textY + index * layout.lineHeight },
              child: leaf(ctx.ref(`line-${index}`), line.text, index === layout.lines.length - 1),
            })),
          ],
        };
      }
      const spans = sentenceSpansOf(p);
      if (spans.length >= 2) {
        const text = textOf(p);
        const lineHeight = lineHeightOf(fontSize);
        const groups = spans.flatMap((span, sentenceIndex): KernelNode[] => {
          const fragments = lines.flatMap((line, lineIndex): KernelNode[] => {
            const start = Math.max(line.start, span.start);
            const end = Math.min(line.end, span.end);
            if (end <= start) return [];
            const fragment = text.slice(start, end);
            if (!fragment.trim()) return [];
            return [
              {
                kind: "transform",
                matrix: { a: 1, b: 0, c: 0, d: 1, e: measureText(text.slice(line.start, start), { fontSize }).width, f: lineIndex * lineHeight },
                child: leaf(ctx.ref(`sent-${sentenceIndex}-line-${lineIndex}`), fragment, sentenceIndex === spans.length - 1 && lineIndex === lines.length - 1),
              },
            ];
          });
          return fragments.length > 0 ? [{ kind: "group", id: ctx.ref(`sent-${sentenceIndex}`), children: fragments }] : [];
        });
        if (groups.length >= 2) return { kind: "group", id: ctx.ref("root"), children: groups };
      }
      if (lines.length === 1) return leaf(ctx.ref("root"), textOf(p), true);

      const lineHeight = lineHeightOf(fontSize);
      const children: KernelNode[] = lines.map((line, index) => ({
        kind: "transform",
        matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: index * lineHeight },
        // 分隔线只画在最后一行下方。
        child: leaf(ctx.ref(`line-${index}`), line.text, index === lines.length - 1),
      }));
      return { kind: "group", id: ctx.ref("root"), children };
    },
  });
}
