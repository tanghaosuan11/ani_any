import { z } from "zod";
import type { ComponentEditorSpec, ComponentRecipe, KernelNode } from "@aniany/contracts";
import { TEXT_TOKEN_SIZE, breakLines, measureText } from "@aniany/core";
import { defineComponent } from "./define-component";

/**
 * 「要点 / 步骤」组件：把一个 beat 的多句讲解排成带标题的项目符号卡片。
 * 纯数据 + 纯展开，不引入坐标到上游。
 *
 * implements: visual.steps（由 composition 按能力选中）。
 */

interface StepsProps {
  title?: string;
  items?: string[];
}

const stepsPropsSchema = z
  .object({
    title: z.string().optional(),
    items: z.array(z.string()).optional(),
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
const TITLE_FONT_SIZE = TEXT_TOKEN_SIZE[TITLE_TOKEN]!;
const BODY_FONT_SIZE = TEXT_TOKEN_SIZE[BODY_TOKEN]!;
const BULLET_INDENT = 28;
const PADDING = 8;

function titleHeight(title: string | undefined): number {
  return title ? Math.round(TITLE_FONT_SIZE * 1.4) + 12 : 0;
}

function bodyLineHeight(): number {
  return Math.round(BODY_FONT_SIZE * 1.5);
}

const BULLET = "• ";

/**
 * 条目的各行：放得进一行时就是「• 条目」本身（与不换行时完全一致）；
 * 放不下时按换行宽度折行，项目符号只在第一行，续行缩进到符号之后（dx）。
 */
function itemRows(item: string, maxWidth: number | undefined): Array<{ text: string; dx: number }> {
  const whole = `${BULLET}${item}`;
  const available = maxWidth === undefined ? undefined : maxWidth - BULLET_INDENT - PADDING * 2;
  if (available === undefined || measureText(whole, { fontSize: BODY_FONT_SIZE }).width <= available) return [{ text: whole, dx: 0 }];
  const bulletWidth = measureText(BULLET, { fontSize: BODY_FONT_SIZE }).width;
  return breakLines(item, { fontSize: BODY_FONT_SIZE, maxWidth: available - bulletWidth }).map((line, index) =>
    index === 0 ? { text: `${BULLET}${line.text}`, dx: 0 } : { text: line.text, dx: bulletWidth }
  );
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
      const p = props as StepsProps;
      const rows = (p.items ?? []).flatMap((item) => itemRows(item, ctx?.maxWidth));
      const lineHeight = bodyLineHeight();
      const width = Math.max(
        p.title ? measureText(p.title, { fontSize: TITLE_FONT_SIZE }).width : 0,
        ...rows.map((row) => row.dx + measureText(row.text, { fontSize: BODY_FONT_SIZE }).width)
      );
      return {
        width: Math.max(160, Math.ceil(width) + BULLET_INDENT + PADDING * 2),
        height: Math.max(48, titleHeight(p.title) + rows.length * lineHeight + PADDING * 2),
      };
    },

    parts(props) {
      return ((props as StepsProps).items ?? []).map((_, index) => ({ name: `item-${index}`, enter: "fade" as const }));
    },

    expand(props, ctx) {
      const p = props as StepsProps;
      const items = p.items ?? [];
      const children: KernelNode[] = [];

      if (p.title) {
        children.push({
          kind: "leaf",
          id: ctx.ref("title"),
          shape: { kind: "text", runs: [{ text: p.title }], style: { token: TITLE_TOKEN, weight: "bold" } },
          paint: [{ kind: "fill", token: "accent.primary" }],
        });
      }

      const lineHeight = bodyLineHeight();
      const top = titleHeight(p.title);
      const textLeaf = (id: string, text: string): KernelNode => ({
        kind: "leaf",
        id,
        shape: { kind: "text", runs: [{ text }], style: { token: BODY_TOKEN } },
        paint: [{ kind: "fill", token: "text.primary" }],
      });
      let row = 0;
      items.forEach((item, index) => {
        const rows = itemRows(item, ctx.maxWidth);
        // 单行条目保持原结构（一个叶子）；折行条目是一个编组，每行一个叶子。
        const child: KernelNode =
          rows.length === 1
            ? textLeaf(ctx.ref(`item-${index}`), rows[0]!.text)
            : {
                kind: "group",
                id: ctx.ref(`item-${index}`),
                children: rows.map((line, k) => ({
                  kind: "transform",
                  matrix: { a: 1, b: 0, c: 0, d: 1, e: line.dx, f: k * lineHeight },
                  child: textLeaf(ctx.ref(`item-${index}-line-${k}`), line.text),
                })),
              };
        children.push({
          kind: "transform",
          matrix: { a: 1, b: 0, c: 0, d: 1, e: BULLET_INDENT, f: top + row * lineHeight },
          child,
        });
        row += rows.length;
      });

      return { kind: "group", id: ctx.ref("root"), children };
    },
  });
}
