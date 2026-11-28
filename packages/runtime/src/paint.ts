import { LINE_HEIGHT_RATIO, NARRATION_FIT_MIN, TYPE_SCALE, measureText } from "@aniany/core";
import type { Paint, Shape } from "@aniany/contracts";
import type { Theme } from "./theme";

/**
 * 画法解析：把内核里的 paint token / 文字样式按主题解析成具体取值（颜色、字号……）。
 * 取值顺序与兜底色是各渲染端共同的规则，渲染端只负责把结果换成自己的绘制方式。
 */

/** 与具体图元无关的主题色（高亮、描边兜底）。 */
export interface ThemeColors {
  highlight: string;
  highlightFill: string;
  /** 图元没有可解析的描边色时用它。 */
  fallbackStroke: string;
}

export function themeColors(theme: Theme): ThemeColors {
  return {
    highlight: theme.resolve("accent.highlight") ?? "#4c9aff",
    highlightFill: theme.resolve("accent.highlightFill") ?? "rgba(76,154,255,0.10)",
    fallbackStroke: theme.resolve("line.strong") ?? "#8b8b9e",
  };
}

/** 阴影（px）：x / y 偏移、模糊半径（CSS 含义；Skia 等按 sigma ≈ blur / 2 换算）、颜色。 */
export interface ShadowValue {
  x: number;
  y: number;
  blur: number;
  color: string;
}

const LENGTH = /^(-?(?:\d+\.?\d*|\.\d+))(?:px)?$/;

/**
 * 解析主题里的阴影 token：`x y [blur] color`，颜色可在前或在后（如 `0 2px 4px rgba(…)`、`rgb(…) 0px 0px 2px`）。
 * 长度只支持 px（单位可省）；格式不对（没有颜色、长度不是 2～3 个）时返回 undefined，即不画阴影。
 */
export function parseShadow(value: string): ShadowValue | undefined {
  const parts = value.trim().match(/[^\s(]+\([^)]*\)|[^\s]+/g) ?? [];
  const lengths: number[] = [];
  const colors: string[] = [];
  for (const part of parts) {
    const length = LENGTH.exec(part);
    if (length) lengths.push(Number(length[1]));
    else colors.push(part);
  }
  if (lengths.length < 2 || lengths.length > 3 || colors.length !== 1) return undefined;
  return { x: lengths[0]!, y: lengths[1]!, blur: lengths[2] ?? 0, color: colors[0]! };
}

export interface ResolvedPaint {
  fill?: string;
  /** 描边色；有描边 paint 但主题没给颜色时缺省（渲染端用 ThemeColors.fallbackStroke）。 */
  stroke?: string;
  /** 是否声明了描边：只有填充的形状（如箭头）画出时不走描边、最后淡入。 */
  hasStroke: boolean;
  strokeWidth?: number;
  /** 虚线样式（非空时才给）。 */
  dash?: number[];
  /** 自上而下的两个渐变色；主题没给或格式不对时缺省（退回 fill）。 */
  gradient?: [string, string];
  /** 阴影；主题没给或格式不对时缺省。 */
  shadow?: ShadowValue;
}

export function resolvePaint(paint: Paint[], theme: Theme): ResolvedPaint {
  const fillToken = paint.find((p) => p.kind === "fill")?.token;
  const stroke = paint.find((p) => p.kind === "stroke");
  const fill = fillToken ? theme.resolve(fillToken) : undefined;
  const strokeColor = stroke ? theme.resolve(stroke.token) : undefined;
  const gradientToken = paint.find((p) => p.kind === "gradient")?.token;
  const stops = gradientToken ? theme.resolve(gradientToken)?.split("|") : undefined;
  const shadowToken = paint.find((p) => p.kind === "shadow")?.token;
  const shadowValue = shadowToken ? theme.resolve(shadowToken) : undefined;
  const shadow = shadowValue ? parseShadow(shadowValue) : undefined;
  return {
    ...(fill !== undefined ? { fill } : {}),
    ...(strokeColor !== undefined ? { stroke: strokeColor } : {}),
    hasStroke: stroke !== undefined,
    ...(stroke?.width ? { strokeWidth: stroke.width } : {}),
    ...(stroke?.dash && stroke.dash.length > 0 ? { dash: stroke.dash } : {}),
    ...(stops && stops.length === 2 ? { gradient: [stops[0]!.trim(), stops[1]!.trim()] as [string, string] } : {}),
    ...(shadow ? { shadow } : {}),
  };
}

/** 字幕（屏幕空间，不受相机影响）的版式：位置与留白按画面比例 / 字号比例给，各渲染端共用。 */
export const SUBTITLE_LAYOUT = {
  /** 字幕离底边的距离（占画面高度的比例），落在布局预留的底部字幕带内。 */
  bottomRatio: 0.03,
  /** 字幕最大宽度（占画面宽度的比例）：与安全区一致，长句靠字号缩放保持单行。 */
  maxWidthRatio: 0.88,
  /** 底部渐变遮罩高度（占画面高度的比例）；主题提供 scrim 时使用。 */
  scrimHeightRatio: 0.22,
  /** 行高（字号的倍数）。 */
  lineHeight: 1.4,
  /** 底板内边距（字号的倍数）：上下、左右；只在不使用 scrim 时生效。 */
  padding: { y: 0.35, x: 0.9 },
  /** 底板圆角（字号的倍数）。 */
  radius: 0.5,
} as const;

/** 字宽表与真实字体的偏差余量（字幕专用，宁可多缩一点也不要折行）。 */
const FONT_WIDTH_SAFETY = 1.06;
/** 字幕最多占三行；超过时继续缩小，避免压出底部字幕带。 */
const MAX_SUBTITLE_LINES = 3;

/**
 * 字幕按可用宽度自动降档：先允许换行到三行，三行仍放不下才等比缩小。
 * 字号下限 50%，保证极长句子也不会缩到不可读。
 */
export function narrationFontFit(text: string, fontSize: number, viewportWidth: number): number {
  if (!text || fontSize <= 0 || viewportWidth <= 0) return fontSize;
  const perLine = viewportWidth * SUBTITLE_LAYOUT.maxWidthRatio;
  const available = perLine * MAX_SUBTITLE_LINES - fontSize * SUBTITLE_LAYOUT.padding.x * 2;
  if (available <= 0) return fontSize;
  // 字宽表按 CJK 1em 估，真实字体（PingFang / Noto）比它宽一点；不留余量就会差两个字而折行。
  const width = measureText(text, { fontSize }).width * FONT_WIDTH_SAFETY;
  if (width <= available) return fontSize;
  return Math.max(NARRATION_FIT_MIN, available / width) * fontSize;
}

export interface NarrationStyle {
  color?: string;
  /** 文字底板颜色（整块贴合文字）；缺省不画底板。 */
  background?: string;
  /** 底部渐变遮罩；主题提供时优先于底板。 */
  scrim?: string;
  /** 文字阴影（可选描边效果）。 */
  shadow?: ShadowValue;
  /** 字号（px，已按 uiScale 放大）。 */
  fontSize?: number;
  fontFamily?: string;
}

/** 字幕样式：颜色 / 底板 / 阴影走主题 token，字号按 compile 给出的 uiScale 放大（与内容放大同源）。 */
export function resolveNarrationStyle(theme: Theme, uiScale: number): NarrationStyle {
  const color = theme.resolve("narration.color");
  const background = theme.resolve("narration.background");
  const scrim = theme.resolve("narration.scrim");
  const shadowValue = theme.resolve("narration.shadow");
  const shadow = shadowValue ? parseShadow(shadowValue) : undefined;
  const size = theme.fontSize?.("narration");
  const fontFamily = theme.fontFamily?.("narration") ?? theme.fontFamily?.("text.body");
  return {
    ...(color !== undefined ? { color } : {}),
    ...(background ? { background } : {}),
    ...(scrim ? { scrim } : {}),
    ...(shadow ? { shadow } : {}),
    ...(size ? { fontSize: Math.round(size * uiScale) } : {}),
    ...(fontFamily ? { fontFamily } : {}),
  };
}

type TextShape = Extract<Shape, { kind: "text" }>;

export interface ResolvedTextStyle {
  fontSize?: number;
  fontFamily?: string;
  weight?: "bold" | "normal";
  textAlign?: NonNullable<TextShape["style"]>["textAlign"];
  lineHeight?: number;
  /** 文字下方分隔线的颜色（声明了 divider 时才给）。 */
  dividerColor?: string;
}

export interface TextBox {
  text: string;
  fontSize: number;
  /** 行盒倍数：fontSize × lineHeight（与 measureText 同一口径）。 */
  lineHeight: number;
  families: string[];
  weight: "bold" | "normal";
  dividerColor?: string;
}

/**
 * 文字渲染需要的最小集合。行盒口径必须和 compile 的 measureText 一致（`LINE_HEIGHT_RATIO`），
 * 后端不能用自己的字体默认行高，否则两端基线对不上。
 */
export function textBox(shape: TextShape, theme: Theme, fill: string | undefined): TextBox {
  const style = resolveTextStyle(shape, theme, fill);
  const families = (style.fontFamily ?? "").split(",").map((s) => s.trim()).filter((s) => s.length > 0);
  return {
    text: shape.runs.map((run) => run.text).join(""),
    fontSize: style.fontSize ?? TYPE_SCALE.body,
    lineHeight: style.lineHeight ?? LINE_HEIGHT_RATIO,
    families: families.length > 0 ? families : ["sans-serif"],
    weight: style.weight ?? "normal",
    ...(style.dividerColor ? { dividerColor: style.dividerColor } : {}),
  };
}

/** 文字样式：字号按「显式字号 > 样式 token > 正文」取，字体族按「样式 token > 正文」取。 */
export function resolveTextStyle(shape: TextShape, theme: Theme, fill: string | undefined): ResolvedTextStyle {
  const style = shape.style;
  const token = style?.token;
  const fontSize = style?.fontSize ?? (token ? theme.fontSize?.(token) : undefined) ?? theme.fontSize?.("text.body");
  const fontFamily = theme.fontFamily?.(token ?? "text.body") ?? theme.fontFamily?.("text.body");
  return {
    ...(fontSize ? { fontSize } : {}),
    ...(fontFamily ? { fontFamily } : {}),
    ...(style?.weight ? { weight: style.weight } : {}),
    ...(style?.textAlign ? { textAlign: style.textAlign } : {}),
    ...(style?.lineHeight ? { lineHeight: style.lineHeight } : {}),
    ...(style?.divider ? { dividerColor: theme.resolve("accent.primary") ?? fill ?? "#5b9dff" } : {}),
  };
}
