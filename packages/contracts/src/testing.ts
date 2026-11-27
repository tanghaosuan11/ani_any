import { z } from "zod";
import type { ComponentRecipe } from "./component-recipe";
import type { AnySchema } from "./schema";

/**
 * 测试替身（非合同、非生产组件）：多个包的测试共用的简易文本组件。
 * 经子路径 `@aniany/contracts/testing` 导出，主入口不导出；生产文字组件是 @aniany/components 的 paragraphRecipe。
 */

const TextPropsSchema = z
  .object({ text: z.string().optional(), latex: z.string().optional() })
  .passthrough();

/**
 * 测试用的简单文本组件配方：把 props.text（或 props.latex）展开成一个 text 内核叶子。
 */
export function textRecipe(
  type: string,
  opts: { implements?: string[]; category?: string } = {}
): ComponentRecipe {
  return {
    type,
    version: "1",
    propsSchema: TextPropsSchema as AnySchema,
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "text"],
    semanticCategory: opts.category ?? "text",
    implements: opts.implements ?? [],
    expand(props, ctx) {
      const p = props as Record<string, unknown>;
      const text = typeof p.text === "string" ? p.text : typeof p.latex === "string" ? p.latex : "";
      // 可选样式：token（走 theme 字号）或内联 fontSize（如标题/字幕）；weight / colorToken 用于标题层级。
      const styleToken = typeof p.styleToken === "string" ? p.styleToken : undefined;
      const fontSize = typeof p.fontSize === "number" ? p.fontSize : undefined;
      const weight: "bold" | "normal" | undefined =
        p.weight === "bold" ? "bold" : p.weight === "normal" ? "normal" : undefined;
      const colorToken = typeof p.colorToken === "string" ? p.colorToken : "text.primary";
      const divider = p.divider === true;
      const style =
        styleToken !== undefined || fontSize !== undefined || weight !== undefined || divider
          ? {
              ...(styleToken !== undefined ? { token: styleToken } : {}),
              ...(fontSize !== undefined ? { fontSize } : {}),
              ...(weight !== undefined ? { weight } : {}),
              ...(divider ? { divider: true } : {}),
            }
          : undefined;
      return {
        kind: "leaf",
        id: ctx.ref("root"),
        shape: { kind: "text", runs: [{ text }], ...(style ? { style } : {}) },
        paint: [{ kind: "fill", token: colorToken }],
      };
    },
  };
}
