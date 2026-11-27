import { z } from "zod";
import type { ComponentEditorSpec, ComponentRecipe, KernelNode } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, breakLines, type BrokenLine } from "@aniany/core";
import { defineComponent } from "./define-component";
import { TextStylePropsSchema, colorTokenOfText, fontSizeOfText, textStyleOf, type TextStyleProps } from "./text-style";

/**
 * 段落组件（implements visual.text）：按布局给出的换行宽度断行，每行一个文本叶子。
 *
 * - 单行时与 contracts 的 textRecipe 输出一致（单个叶子、样式与留白相同）；
 *   放不下时折成多行（group + 每行一个 transform 定位的叶子）。
 * - 断行用 core 的 breakLines（实测字宽表 + 避头避尾），测量与展开用同一换行宽度，结果一致。
 */

/** 与编译期文本测量一致的留白（宽 +24、高 +8）。 */
const PAD_X = 24;
const PAD_Y = 8;

interface ParagraphProps extends TextStyleProps {
  text?: string;
  latex?: string;
}

const paragraphPropsSchema = TextStylePropsSchema.extend({
  text: z.string().optional(),
  latex: z.string().optional(),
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
      const lines = linesOf(p, ctx?.maxWidth);
      const width = Math.max(0, ...lines.map((line) => line.width));
      return { width: width + PAD_X, height: lines.length * lineHeightOf(fontSizeOfText(p)) + PAD_Y };
    },

    expand(props, ctx) {
      const p = props as ParagraphProps;
      const colorToken = colorTokenOfText(p, "text.primary");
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
      if (lines.length === 1) return leaf(ctx.ref("root"), textOf(p), true);

      const lineHeight = lineHeightOf(fontSizeOfText(p));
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
