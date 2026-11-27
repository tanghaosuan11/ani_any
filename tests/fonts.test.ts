import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STAGE_FONT_FAMILY, defaultTheme } from "@aniany/renderer-web";
import { rewriteStageFontCss } from "../scripts/lib/stage-fonts";

const FONTS = join(process.cwd(), "assets", "fonts");

describe("统一舞台字体（旧项目 assets）", () => {
  it("字体资产与 @font-face 存在", () => {
    expect(existsSync(join(FONTS, "geist-mono-400.woff2"))).toBe(true);
    expect(existsSync(join(FONTS, "geist-mono-600.woff2"))).toBe(true);
    expect(existsSync(join(FONTS, "geist-mono-700.woff2"))).toBe(true);
    expect(existsSync(join(FONTS, "cjk"))).toBe(true);
    const css = readFileSync(join(FONTS, "stage-fonts.css"), "utf-8");
    expect(css).toContain("font-family: 'AniAny Stage'");
    expect(css).toContain("unicode-range:");
  });

  it("默认字体族是中英文统一字体", () => {
    expect(defaultTheme.fontFamily?.("text.body")).toBe(STAGE_FONT_FAMILY);
    expect(STAGE_FONT_FAMILY).toContain("AniAny Stage");
    expect(STAGE_FONT_FAMILY).toContain("Noto Sans SC");
  });

  it("内联 CSS 时改写字体路径", () => {
    expect(rewriteStageFontCss("src: url(./geist-mono-400.woff2) format('woff2');")).toBe(
      "src: url(./fonts/geist-mono-400.woff2) format('woff2');"
    );
    expect(rewriteStageFontCss("src: url(./cjk/400-4.woff2) format('woff2');")).toBe(
      "src: url(./fonts/cjk/400-4.woff2) format('woff2');"
    );
  });
});
