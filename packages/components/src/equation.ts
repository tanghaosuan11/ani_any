import { z } from "zod";
import type { ComponentEditorSpec, ComponentRecipe, KernelNode, TypesetResult } from "@aniany/contracts";
import { defineComponent } from "./define-component";
import { colorTokenOfText } from "./text-style";

const EquationPropsSchema = z
  .object({
    text: z.string().optional(),
    latex: z.string().optional(),
    transform: z.unknown().optional(),
    colorToken: z.string().optional(),
    textRole: z.string().optional(),
  })
  .passthrough();

const equationEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.equation.title",
  defaults: { latex: "x^2 + 1", colorToken: "ui.ink.900" },
  fields: [
    { path: "/latex", labelKey: "editor.field.latex", control: "latex", required: true },
    { path: "/textRole", labelKey: "editor.field.textRole", control: "select", optionsRef: "design.textRole", advanced: true },
    { path: "/colorToken", labelKey: "editor.field.colorToken", control: "token", tokenKind: "color" },
  ],
};

/**
 * 公式组件：每个 term 一个节点，term 几何优先用 typeset 压平的 path，压不平才退回 image。
 * 无 typeset 或无法分 term 时退化为整张 SVG 的单个 leaf。
 */
export function equationRecipe(): ComponentRecipe {
  return defineComponent({
    type: "equation",
    version: "1",
    props: EquationPropsSchema,
    editor: equationEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "path", "image", "group", "transform"],
    semanticCategory: "math",
    implements: ["visual.equation.transform"],
    measure(props, ctx) {
      const p = props as Record<string, unknown>;
      const latex = typeof p.latex === "string" ? p.latex : typeof p.text === "string" ? p.text : "";
      if (!latex || !ctx?.typesetMath) return undefined;
      const result = ctx.typesetMath(latex);
      if (!result.size) return undefined;
      return { ...result.size, ...(result.alignX !== undefined ? { alignX: result.alignX } : {}) };
    },
    expand(props, ctx) {
      const p = props as Record<string, unknown>;
      // latex 优先；内容层暂未产出 latex 时回退 text。
      const latex = typeof p.latex === "string" ? p.latex : typeof p.text === "string" ? p.text : "";
      const colorToken = colorTokenOfText(p, "text.primary");
      const result: TypesetResult = ctx.typesetMath
        ? ctx.typesetMath(latex)
        : { assetRef: `formula:${latex}`, terms: [] };

      // 每个 term 一个 leaf，用 transform 定位到公式内的横向偏移。
      if (result.terms.length > 0 && result.terms.every((t) => t.assetRef)) {
        const children: KernelNode[] = result.terms.map((t) => {
          // 压平成功发 path，否则退回内联 SVG；空 d 是 MathJax 的隐形字符。
          const shape = t.d !== undefined
            ? ({ kind: "path", d: t.d } as const)
            : ({ kind: "image", assetRef: t.assetRef! } as const);
          const leaf: KernelNode = {
            kind: "leaf",
            id: ctx.ref(t.id),
            shape,
            paint: [{ kind: "fill", token: colorToken }],
          };
          return { kind: "transform", matrix: { a: 1, b: 0, c: 0, d: 1, e: t.bbox.x, f: 0 }, child: leaf };
        });
        return { kind: "group", id: ctx.ref("root"), children };
      }

      // 兜底：整图单个 leaf。
      return {
        kind: "leaf",
        id: ctx.ref("root"),
        shape: { kind: "image", assetRef: result.assetRef, ...(result.terms.length > 0 ? { terms: result.terms } : {}) },
        paint: [{ kind: "fill", token: colorToken }],
      };
    },
    anchors: () => [{ side: "left" }, { side: "right" }],
  });
}
