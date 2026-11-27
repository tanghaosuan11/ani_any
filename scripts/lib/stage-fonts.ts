import { cpSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 统一舞台字体（旧项目 assets）：
 * - 中文 Noto Sans SC 子集、西文 Geist Mono；
 * - 字体名 "AniAny Stage"，CSS 由 `assets/fonts/stage-fonts.css` 提供。
 *
 * 宿主（demo/visual/qa）把字体复制到输出目录的 `fonts/`，并把 CSS 内联进 HTML。
 */

const SOURCE = join(process.cwd(), "assets", "fonts");

/** 原 CSS 在 fonts/ 目录内用 `url(./...)`；内联到 outDir/*.html 后改为 `url(./fonts/...)`。 */
export function rewriteStageFontCss(css: string): string {
  return css.replace(/url\(\.\//g, "url(./fonts/");
}

/**
 * 复制字体到 `outDir/fonts/`，返回可内联到 HTML 的 @font-face CSS。
 * 输出目录通常是 gitignore 的 `tests/visual/__output__/` 或临时目录。
 */
export function stageFontsCss(outDir: string): string {
  const dest = join(outDir, "fonts");
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(SOURCE, { withFileTypes: true })) {
    cpSync(join(SOURCE, entry.name), join(dest, entry.name), { recursive: true });
  }
  return rewriteStageFontCss(readFileSync(join(SOURCE, "stage-fonts.css"), "utf-8"));
}
