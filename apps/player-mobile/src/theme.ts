import { DEFAULT_THEME_ID, THEME_TOKEN_PRESETS, tokenTheme, type Theme } from "@aniany/runtime";

/** 原生端主题：颜色/字号取 runtime 预设，字体栈由本端提供。 */
export const FONT_STACK = [
  "Menlo",
  "Roboto Mono",
  "monospace",
  "PingFang SC",
  "Noto Sans CJK SC",
  "sans-serif",
] as const;

/** 供 runtime 的主题解析用（`Theme.fontFamily` 只要一个字符串）。 */
export const FONT_FAMILY = FONT_STACK.join(", ");

/** 主题预设（按 playable 的 theme.id 选）；未知 id 用默认主题。 */
export const THEMES: Readonly<Record<string, Theme>> = Object.fromEntries(
  Object.entries(THEME_TOKEN_PRESETS).map(([id, tokens]) => [id, tokenTheme(tokens, () => FONT_FAMILY)])
);

export function themeForId(id: string | undefined): Theme {
  return (id ? THEMES[id] : undefined) ?? THEMES[DEFAULT_THEME_ID]!;
}
