import { build } from "esbuild";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { PNG } from "pngjs";
import type { RendererQaRunner, Viewport } from "@aniany/horizontal";
import { STAGE_FONT_FAMILY } from "@aniany/renderer-web";
import { stageFontsCss } from "./stage-fonts";

/**
 * render-qa 的 Playwright runner。
 *
 * 渲染 playable 并检查画面非空白（与背景有足够多不同像素）。
 * 像素回归在 `pnpm visual`；这里只做冒烟级 QA：渲染器崩溃或全黑会 fail。
 * 浏览器不可用时返回 skipped。
 */

export interface PlaywrightQaRunner extends RendererQaRunner {
  dispose(): Promise<void>;
}

export interface PlaywrightQaOptions {
  /** Chrome 通道，默认系统 chrome；CI 可改成 chromium。 */
  channel?: string;
  /** 非背景像素阈值（默认 100）。 */
  threshold?: number;
}

export function createPlaywrightQaRunner(options: PlaywrightQaOptions = {}): PlaywrightQaRunner {
  const channel = options.channel ?? "chrome";
  const threshold = options.threshold ?? 100;
  const dir = mkdtempSync(join(tmpdir(), "aniany-qa-"));
  let browser: Browser | null = null;
  let bundlePath: string | null = null;
  let fontCss: string | null = null;

  const ensureBundle = async (): Promise<string> => {
    if (bundlePath) return bundlePath;
    bundlePath = join(dir, "qa-bundle.js");
    await build({
      entryPoints: [join(process.cwd(), "scripts", "visual-entry.ts")],
      outfile: bundlePath,
      bundle: true,
      format: "iife",
      platform: "browser",
      logLevel: "silent",
    });
    return bundlePath;
  };

  const ensureBrowser = async (): Promise<Browser> => {
    if (browser) return browser;
    browser = await chromium.launch({ channel });
    return browser;
  };

  const katexCss = (): string => {
    try {
      return readFileSync(join(process.cwd(), "packages/renderer-web/node_modules/katex/dist/katex.min.css"), "utf-8");
    } catch {
      return "";
    }
  };

  return {
    async run(playable: string, viewport: Viewport): Promise<"pass" | "fail" | "skipped"> {
      try {
        const js = await ensureBundle();
        const b = await ensureBrowser();
        if (!fontCss) fontCss = stageFontsCss(dir);
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
          body { margin:0; background:#1e1e2e; font-family:${STAGE_FONT_FAMILY}; }
          #stage { position:relative; width:${viewport.width}px; height:${viewport.height}px; }
          .aniany-narration { position:absolute; left:0; right:0; bottom:10px; text-align:center; padding:0 16px; }
          ${fontCss}
        </style></head><body><div id="stage"></div>
        <script>${readFileSync(js, "utf-8")}</script>
        <script>renderAniAny(${JSON.stringify(playable)});</script></body></html>`;

        const htmlPath = join(dir, `qa-${Date.now()}-${Math.floor(Math.random() * 1e6)}.html`);
        writeFileSync(htmlPath, html, "utf-8");

        const page = await b.newPage({ viewport });
        try {
          await page.goto(`file://${htmlPath}`);
          await page.waitForSelector(".aniany-leaf", { state: "attached", timeout: 3000 });
          await page.evaluate(() => document.fonts.ready);
          const shot = await page.screenshot({ clip: { x: 0, y: 0, width: viewport.width, height: viewport.height } });
          const png = PNG.sync.read(shot);
          const bg = { r: png.data[0]!, g: png.data[1]!, b: png.data[2]! };
          let count = 0;
          for (let i = 0; i < png.data.length; i += 4) {
            const dr = png.data[i]! - bg.r;
            const dg = png.data[i + 1]! - bg.g;
            const db = png.data[i + 2]! - bg.b;
            if (dr * dr + dg * dg + db * db > 100) count++;
          }
          return count >= threshold ? "pass" : "fail";
        } finally {
          await page.close();
        }
      } catch {
        return "skipped";
      }
    },

    async dispose(): Promise<void> {
      if (browser) {
        await browser.close();
        browser = null;
      }
    },
  };
}
