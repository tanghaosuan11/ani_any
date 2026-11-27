import { z } from "zod";
import type { ComponentEditorSpec, ComponentRecipe, KernelNode, Rect } from "@aniany/contracts";
import { defineComponent } from "./define-component";
import { colorTokenOfText, type TextStyleProps } from "./text-style";

/**
 * 标注组件（implements visual.annotation）：沿给定的位置框画框 / 下划线 / 删除线 / 波浪线 / 圈，或在其左侧画勾 / 叉。
 *
 * - 只处理位置框（ctx.targets，相对本节点左上角），由 compile 从宿主组件的 parts 换算。
 * - 位置框是字面框（高 = 字号）：线宽、留白、波幅都按框高取比例，随宿主缩放自然变化。
 * - 每个位置框一条路径（跨行时多条），统一用虚线模式 [L, L]（L = 最长一条的长度），
 *   静止时完整显示；compile 可用 dashOffset 从 L 补间到 0 实现画入动画。
 */

export type AnnotationShape = "box" | "underline" | "strike" | "wave" | "circle" | "tick" | "cross" | "marker";

export interface AnnotationProps extends Pick<TextStyleProps, "colorToken"> {
  shape?: AnnotationShape;
  /** 标注含义（由 composition 写入，供设计检查区分强调与语义标记）。 */
  meaning?: "error" | "correct" | "key" | "trap" | "answer";
}

const annotationPropsSchema = z
  .object({
    shape: z.enum(["box", "underline", "strike", "wave", "circle", "tick", "cross", "marker"]).optional(),
    meaning: z.enum(["error", "correct", "key", "trap", "answer"]).optional(),
    colorToken: z.string().optional(),
  })
  .passthrough();

const annotationEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.annotation.title",
  defaults: { shape: "underline", colorToken: "ui.accent.highlight" },
  fields: [
    {
      path: "/shape",
      labelKey: "editor.field.shape",
      control: "select",
      options: [
        { value: "box", labelKey: "editor.option.shape.box" },
        { value: "underline", labelKey: "editor.option.shape.underline" },
        { value: "strike", labelKey: "editor.option.shape.strike" },
        { value: "wave", labelKey: "editor.option.shape.wave" },
        { value: "circle", labelKey: "editor.option.shape.circle" },
        { value: "tick", labelKey: "editor.option.shape.tick" },
        { value: "cross", labelKey: "editor.option.shape.cross" },
        { value: "marker", labelKey: "editor.option.shape.marker" },
      ],
    },
    { path: "/colorToken", labelKey: "editor.field.colorToken", control: "token", tokenKind: "color" },
  ],
};

const round = (n: number) => Math.round(n * 10) / 10;

interface Stroke {
  d: string;
  length: number;
}

function strokeOf(shape: AnnotationShape, r: Rect): Stroke {
  const h = r.height;
  if (shape === "box") {
    const pad = h * 0.18;
    const x = r.x - pad;
    const y = r.y - pad;
    const w = r.width + pad * 2;
    const hh = h + pad * 2;
    const c = Math.min(h * 0.3, w / 2, hh / 2);
    const d =
      `M${round(x + c)} ${round(y)} H${round(x + w - c)} Q${round(x + w)} ${round(y)} ${round(x + w)} ${round(y + c)} ` +
      `V${round(y + hh - c)} Q${round(x + w)} ${round(y + hh)} ${round(x + w - c)} ${round(y + hh)} ` +
      `H${round(x + c)} Q${round(x)} ${round(y + hh)} ${round(x)} ${round(y + hh - c)} ` +
      `V${round(y + c)} Q${round(x)} ${round(y)} ${round(x + c)} ${round(y)} Z`;
    return { d, length: 2 * (w + hh) };
  }
  if (shape === "circle") {
    // 椭圆从顶部起笔、两段圆弧闭合；短的位置框（单个字）近似正圆。
    const ry = h / 2 + h * 0.35;
    const rx = Math.max(r.width / 2 + h * 0.35, ry);
    const cx = r.x + r.width / 2;
    const cy = r.y + h / 2;
    const d =
      `M${round(cx)} ${round(cy - ry)} A${round(rx)} ${round(ry)} 0 1 1 ${round(cx)} ${round(cy + ry)} ` +
      `A${round(rx)} ${round(ry)} 0 1 1 ${round(cx)} ${round(cy - ry)} Z`;
    // Ramanujan 椭圆周长近似；略放大，保证虚线 [L, L] 的实段盖满整圈。
    const perimeter = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
    return { d, length: perimeter * 1.01 };
  }
  if (shape === "strike") {
    const y = r.y + h * 0.55;
    return { d: `M${round(r.x)} ${round(y)} H${round(r.x + r.width)}`, length: r.width };
  }
  if (shape === "wave") {
    const y = r.y + h * 1.15;
    const half = h * 0.25;
    const amplitude = h * 0.1;
    const count = Math.max(1, Math.round(r.width / half));
    const step = r.width / count;
    let d = `M${round(r.x)} ${round(y)}`;
    for (let i = 0; i < count; i++) {
      const sign = i % 2 === 0 ? -1 : 1;
      d += ` Q${round(r.x + step * (i + 0.5))} ${round(y + sign * amplitude * 2)} ${round(r.x + step * (i + 1))} ${round(y)}`;
    }
    // 每段二次曲线约比弦长 10%。
    return { d, length: r.width * 1.1 + amplitude * 2 };
  }
  const y = r.y + h * 1.1;
  return { d: `M${round(r.x)} ${round(y)} H${round(r.x + r.width)}`, length: r.width };
}

/** 勾 / 叉：画在位置框左侧、边长 = 字面高的方格里（如选项标签左边），一条路径。 */
function glyphOf(shape: "tick" | "cross", r: Rect): Stroke {
  const s = r.height;
  const x = r.x - s * 1.25;
  const y = r.y;
  const at = (fx: number, fy: number) => `${round(x + s * fx)} ${round(y + s * fy)}`;
  const len = (ax: number, ay: number, bx: number, by: number) => Math.hypot((bx - ax) * s, (by - ay) * s);
  if (shape === "tick") {
    return { d: `M${at(0.1, 0.55)} L${at(0.4, 0.85)} L${at(0.95, 0.15)}`, length: len(0.1, 0.55, 0.4, 0.85) + len(0.4, 0.85, 0.95, 0.15) };
  }
  return { d: `M${at(0.15, 0.15)} L${at(0.85, 0.85)} M${at(0.85, 0.15)} L${at(0.15, 0.85)}`, length: 2 * len(0.15, 0.15, 0.85, 0.85) };
}

/** 浅底块：文字框外扩一圈的圆角矩形（填充低透明度色，画在文字之上，像荧光笔）。 */
function markerOf(r: Rect): string {
  const pad = r.height * 0.12;
  const x = r.x - pad;
  const y = r.y - pad;
  const w = r.width + pad * 2;
  const h = r.height + pad * 2;
  const c = Math.min(h * 0.3, w / 2);
  return (
    `M${round(x + c)} ${round(y)} H${round(x + w - c)} Q${round(x + w)} ${round(y)} ${round(x + w)} ${round(y + c)} ` +
    `V${round(y + h - c)} Q${round(x + w)} ${round(y + h)} ${round(x + w - c)} ${round(y + h)} ` +
    `H${round(x + c)} Q${round(x)} ${round(y + h)} ${round(x)} ${round(y + h - c)} ` +
    `V${round(y + c)} Q${round(x)} ${round(y)} ${round(x + c)} ${round(y)} Z`
  );
}

function strokesOf(p: AnnotationProps, targets: Rect[] | undefined): Stroke[] {
  const shape = p.shape ?? "underline";
  const rects = (targets ?? []).filter((r) => r.width > 0 && r.height > 0);
  // 勾 / 叉只画一个，跟在第一个位置框旁。
  if (shape === "tick" || shape === "cross") return rects.length > 0 ? [glyphOf(shape, rects[0]!)] : [];
  return rects.map((r) => strokeOf(shape, r));
}

/** 线宽：按字面框高取比例，至少 2px。 */
function strokeWidthOf(targets: Rect[] | undefined): number {
  const h = Math.max(0, ...(targets ?? []).map((r) => r.height));
  return round(Math.max(2, h * 0.08));
}

export function annotationRecipe(type = "annotation"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: annotationPropsSchema,
    editor: annotationEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.none",
    rendererCapabilities: ["renderer.web", "path", "group", "stroke.dash", "tween"],
    semanticCategory: "annotation",
    implements: ["visual.annotation"],

    measure(props, ctx) {
      const targets = ctx?.targets ?? [];
      const width = Math.max(0, ...targets.map((r) => r.x + r.width));
      const height = Math.max(0, ...targets.map((r) => r.y + r.height));
      // 浅底块是填充：描边长度只用来给 compile 一个「出现动画」的时长，
      // 渲染端对 fill-only 路径按透明度淡入（与箭头一致）。
      const strokes = strokesOf(props as AnnotationProps, targets);
      return { width, height, ...(strokes.length > 0 ? { strokeLength: Math.ceil(Math.max(...strokes.map((s) => s.length))) } : {}) };
    },

    expand(props, ctx) {
      const p = props as AnnotationProps;
      if (p.shape === "marker") {
        const token = colorTokenOfText(p, "accent.highlightFill");
        const boxes = (ctx.targets ?? []).filter((r) => r.width > 0 && r.height > 0);
        const children: KernelNode[] = boxes.map((r) => ({
          kind: "leaf",
          shape: { kind: "path", d: markerOf(r) },
          paint: [{ kind: "fill", token }],
        }));
        return { kind: "group", id: ctx.ref("root"), children };
      }
      const strokes = strokesOf(p, ctx.targets);
      const length = Math.ceil(Math.max(0, ...strokes.map((s) => s.length)));
      const width = strokeWidthOf(ctx.targets);
      const token = colorTokenOfText(p, "accent.highlight");
      const children: KernelNode[] = strokes.map((stroke) => ({
        kind: "leaf",
        shape: { kind: "path", d: stroke.d },
        paint: [{ kind: "stroke", token, width, dash: [length, length] }],
      }));
      return { kind: "group", id: ctx.ref("root"), children };
    },
  });
}
