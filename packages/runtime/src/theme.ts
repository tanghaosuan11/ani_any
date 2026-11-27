import { TEXT_TOKEN_SIZE, TOKEN_NUMBERS, TYPE_SCALE, withTokenAliases } from "@aniany/core";

/**
 * 主题 token 解析：颜色、字号、高亮走 token；字体族由渲染端提供。
 * shadow.* 是 `x y blur color`，gradient.* 是 `top|bottom`；主题没给渐变时退回 fill。
 */
export interface Theme {
  resolve(token: string): string | undefined;
  /** 非颜色 token（字号等），单位 px。 */
  fontSize?(token: string): number | undefined;
  /** 字体族 token（由渲染端提供）。 */
  fontFamily?(token: string): string | undefined;
  /** 间距 / 圆角 / 描边 / 命中区等数值 token。 */
  number?(token: string): number | undefined;
}

/** 默认「暖色纸张」配色（沿用旧项目 classroom 主题）。 */
const CLASSROOM_BASE: Readonly<Record<string, string>> = {
  "canvas.background": "#f7f4ec",
  "text.primary": "#1f2430",
  "text.secondary": "#6b7080",
  "ui.ink.700": "#3c4350",
  "line.primary": "#a39b88",
  "line.strong": "#3a4050",
  "fill.soft": "#efe9dc",
  "fill.surface": "#ffffff",
  "accent.primary": "#2f6fde",
  "accent.primarySoft": "rgba(47,111,222,0.10)",
  "accent.highlight": "#e2771d",
  "accent.highlightFill": "rgba(226,119,29,0.12)",
  "accent.warn": "#c99a06",
  "accent.success": "#2e9d5b",
  "accent.error": "#d0453a",
  // 判分浅底（marker）：低透明度填充，画在文字之上仍看得清字。
  "accent.successSoft": "rgba(46,157,91,0.16)",
  "accent.errorSoft": "rgba(208,69,58,0.16)",
  // 字幕：暖纸底板 + 深色字；只包住文字块，不做全宽横条。
  "narration.color": "#2b2f36",
  "narration.background": "rgba(250,247,240,0.92)",
  "narration.scrim": "",
  "shadow.soft": "0 2px 4px rgba(31,36,48,0.12)",
  "shadow.card": "0 6px 18px rgba(31,36,48,0.14)",
  "gradient.surface": "#fbf8f1|#ebe3d2",
  "gradient.primarySoft": "rgba(47,111,222,0.05)|rgba(47,111,222,0.18)",
  "chart.grid.line": "rgba(58,64,80,0.08)",
  "chart.series.1": "#2f6fde",
  "chart.series.2": "#e2771d",
  "chart.series.3": "#2e9d5b",
  "chart.series.4": "#d0453a",
  "chart.series.5": "#8b5cf6",
  "chart.series.6": "#64748b",
  "chart.area": "rgba(47,111,222,0.12)",
};

/** 「黑板」配色：深绿底、粉笔色线条与文字；只覆盖颜色，字号与字体同默认主题。 */
const BLACKBOARD_BASE: Readonly<Record<string, string>> = {
  ...CLASSROOM_BASE,
  "canvas.background": "#32483d",
  "text.primary": "#f1eee4",
  "text.secondary": "#b8c4b6",
  "ui.ink.700": "#d7e0d4",
  "line.primary": "#8fa596",
  "line.strong": "#e9e5d8",
  "fill.soft": "#2f4639",
  "fill.surface": "#2b4035",
  "accent.primary": "#8ec5ff",
  "accent.primarySoft": "rgba(142,197,255,0.14)",
  "accent.highlight": "#f3a35b",
  "accent.highlightFill": "rgba(243,163,91,0.16)",
  "accent.warn": "#f0d264",
  "accent.success": "#7ad19a",
  "accent.error": "#f08a80",
  "accent.successSoft": "rgba(122,209,154,0.20)",
  "accent.errorSoft": "rgba(240,138,128,0.20)",
  "narration.color": "#f1eee4",
  "narration.background": "rgba(10,18,14,0.72)",
  "narration.scrim": "linear-gradient(to top, rgba(10,18,14,0.66) 0%, rgba(10,18,14,0.26) 55%, rgba(10,18,14,0) 100%)",
  "shadow.soft": "0 2px 4px rgba(0,0,0,0.30)",
  "shadow.card": "0 6px 18px rgba(0,0,0,0.35)",
  "gradient.surface": "#33503f|#2a4034",
  "gradient.primarySoft": "rgba(142,197,255,0.08)|rgba(142,197,255,0.22)",
  "chart.grid.line": "rgba(233,229,216,0.14)",
  "chart.series.1": "#8ec5ff",
  "chart.series.2": "#f3a35b",
  "chart.series.3": "#7ad19a",
  "chart.series.4": "#f08a80",
  "chart.series.5": "#c4a7ff",
  "chart.series.6": "#a8b8c8",
  "chart.area": "rgba(142,197,255,0.16)",
};

const DEFAULT_FONT_SIZES: Readonly<Record<string, number>> = {
  ...TEXT_TOKEN_SIZE,
  // 字幕比正文略小（label 档），一句一屏、不与题板抢视线。
  narration: TYPE_SCALE.label,
};

const CLASSROOM_TOKENS = withTokenAliases(CLASSROOM_BASE);
const BLACKBOARD_TOKENS = withTokenAliases(BLACKBOARD_BASE);

/** 主题预设的颜色表（按 SceneDocument.theme.id 选）。 */
export const THEME_TOKEN_PRESETS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  classroom: CLASSROOM_TOKENS,
  blackboard: BLACKBOARD_TOKENS,
};

/** 未知或缺省的 theme.id 用这个预设。 */
export const DEFAULT_THEME_ID = "classroom";

/** 由颜色表构造主题：字号用默认字号表，字体族由渲染端传入。 */
export function tokenTheme(
  tokens: Readonly<Record<string, string>>,
  fontFamily?: (token: string) => string | undefined
): Theme {
  return {
    resolve(token) {
      return tokens[token];
    },
    fontSize(token) {
      return DEFAULT_FONT_SIZES[token];
    },
    number(token) {
      return TOKEN_NUMBERS[token];
    },
    ...(fontFamily ? { fontFamily } : {}),
  };
}
