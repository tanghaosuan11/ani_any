import { build } from "esbuild";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STAGE_FONT_FAMILY } from "@aniany/renderer-web";
import { chromium, type Browser } from "playwright-core";
import { PNG } from "pngjs";
import { stageFontsCss } from "../stage-fonts";
import { diffPng } from "./pixel-diff";

export interface VisualDiffOptions {
  channel?: string;
  threshold?: number;
}

export interface VisualDiffRequest {
  at?: number;
  theme?: string;
  viewport?: { width: number; height: number };
}

export type VisualDiffResult =
  | {
      ok: true;
      width: number;
      height: number;
      changed: number;
      total: number;
      ratio: number;
      before: string;
      after: string;
      diff: string;
    }
  | { ok: false; error: string };

function viewportOf(playable: string): { width: number; height: number } | undefined {
  try {
    const viewport = (JSON.parse(playable) as { viewport?: { width?: unknown; height?: unknown } }).viewport;
    if (typeof viewport?.width === "number" && typeof viewport.height === "number") {
      return { width: viewport.width, height: viewport.height };
    }
  } catch {
    // ignore
  }
  return undefined;
}

function atOf(playable: string): number | undefined {
  try {
    const duration = (JSON.parse(playable) as { duration?: unknown }).duration;
    return typeof duration === "number" ? Math.round(duration * 0.6) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 双 run 视觉 diff：同一个时间点分别渲染 playable，截图像素对比。
 *
 * 这是调试辅助，不作为发布门禁：字体/抗锯齿/系统主题都会产生差异。
 * 浏览器不可用时返回 ok:false，不影响其它接口。
 */
export class VisualDiffer {
  private readonly dir = mkdtempSync(join(tmpdir(), "aniany-visual-diff-"));
  private readonly channel: string;
  private readonly threshold: number;
  private browser: Browser | undefined;
  private bundlePath: string | undefined;
  private fontsCss: string | undefined;

  constructor(options: VisualDiffOptions = {}) {
    this.channel = options.channel ?? "chrome";
    this.threshold = options.threshold ?? 0.1;
  }

  async compare(beforePlayable: string, afterPlayable: string, request: VisualDiffRequest = {}): Promise<VisualDiffResult> {
    try {
      const viewport = request.viewport ?? viewportOf(beforePlayable) ?? { width: 1280, height: 720 };
      const at = request.at ?? atOf(beforePlayable) ?? 0;
      const before = await this.render(beforePlayable, at, viewport, request.theme);
      const after = await this.render(afterPlayable, at, viewport, request.theme);
      const beforePng = PNG.sync.read(before);
      const afterPng = PNG.sync.read(after);
      const diff = diffPng(beforePng, afterPng, this.threshold);
      return {
        ok: true,
        width: beforePng.width,
        height: beforePng.height,
        changed: diff.changed,
        total: diff.total,
        ratio: diff.ratio,
        before: `data:image/png;base64,${before.toString("base64")}`,
        after: `data:image/png;base64,${after.toString("base64")}`,
        diff: `data:image/png;base64,${PNG.sync.write(diff.diff).toString("base64")}`,
      };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async dispose(): Promise<void> {
    await this.browser?.close();
    this.browser = undefined;
  }

  /** 单帧渲染：调试器「导出当前时刻 PNG」用。 */
  async frame(playable: string, request: VisualDiffRequest = {}): Promise<Buffer> {
    const viewport = request.viewport ?? viewportOf(playable) ?? { width: 1280, height: 720 };
    const at = request.at ?? atOf(playable) ?? 0;
    return this.render(playable, at, viewport, request.theme);
  }

  private async render(
    playable: string,
    at: number,
    viewport: { width: number; height: number },
    theme?: string
  ): Promise<Buffer> {
    const js = await this.ensureBundle();
    const browser = await this.ensureBrowser();
    if (!this.fontsCss) this.fontsCss = stageFontsCss(this.dir);
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      html, body { margin:0; background:#1e1e2e; }
      #stage { position:relative; width:${viewport.width}px; height:${viewport.height}px; overflow:hidden; font-family:${STAGE_FONT_FAMILY}; }
      .aniany-narration { position:absolute; left:0; right:0; bottom:10px; text-align:center; padding:0 16px; }
      ${this.fontsCss}
    </style></head><body><div id="stage"></div>
    <script>${readFileSync(js, "utf-8")}</script>
    <script>renderAniAny(${JSON.stringify(playable)}, ${JSON.stringify({ at, ...(theme ? { theme } : {}) })});</script>
    </body></html>`;
    const htmlPath = join(this.dir, `diff-${Date.now()}-${Math.floor(Math.random() * 1e6)}.html`);
    writeFileSync(htmlPath, html, "utf-8");
    const page = await browser.newPage({ viewport });
    try {
      await page.goto(`file://${htmlPath}`);
      await page.waitForSelector(".aniany-leaf", { state: "attached", timeout: 5000 });
      await page.evaluate(() => document.fonts.ready);
      return await page.screenshot({ clip: { x: 0, y: 0, width: viewport.width, height: viewport.height } });
    } finally {
      await page.close();
    }
  }

  private async ensureBundle(): Promise<string> {
    if (this.bundlePath) return this.bundlePath;
    this.bundlePath = join(this.dir, "visual-bundle.js");
    await build({
      entryPoints: [join(process.cwd(), "scripts", "visual-entry.ts")],
      outfile: this.bundlePath,
      bundle: true,
      format: "iife",
      platform: "browser",
      logLevel: "silent",
    });
    return this.bundlePath;
  }

  private async ensureBrowser(): Promise<Browser> {
    if (!this.browser) this.browser = await chromium.launch({ channel: this.channel });
    return this.browser;
  }
}
