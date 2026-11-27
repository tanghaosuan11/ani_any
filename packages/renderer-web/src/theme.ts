import { DEFAULT_THEME_ID, THEME_TOKEN_PRESETS, tokenTheme, type Theme } from "@aniany/runtime";

export type { Theme } from "@aniany/runtime";

/**
 * Web 端主题：颜色与字号来自 runtime 的共享预设，这里只补 Web 专用的 CSS 字体栈。
 *
 * 统一舞台字体（旧项目 ADR 0004）：中文 Noto Sans SC、西文 Geist Mono，
 * 由宿主加载 `assets/fonts/stage-fonts.css` 的 @font-face（字体名 "AniAny Stage"）。
 * 后面的系统字体只在加载失败时兜底。
 */
export const STAGE_FONT_FAMILY = '"AniAny Stage", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';

const stageFont = (): string => STAGE_FONT_FAMILY;

/** 主题预设（按 SceneDocument.theme.id 选）；未知 id 用默认主题。 */
export const THEME_PRESETS: Readonly<Record<string, Theme>> = Object.fromEntries(
  Object.entries(THEME_TOKEN_PRESETS).map(([id, tokens]) => [id, tokenTheme(tokens, stageFont)])
);

export const defaultTheme: Theme = THEME_PRESETS[DEFAULT_THEME_ID]!;

export function themeForId(id: string | undefined): Theme {
  return (id ? THEME_PRESETS[id] : undefined) ?? defaultTheme;
}
