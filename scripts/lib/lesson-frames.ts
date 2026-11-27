import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { STAGE_FONT_FAMILY } from "@aniany/renderer-web";
import { computeRunPlayable } from "./live-run";
import { stageFontsCss } from "./stage-fonts";

/** 只读截图：把运行按幕 × 时间比例渲染成 PNG，供视觉评审 / 人工检查。 */

export interface FrameShot {
  runId: string;
  sceneId: string;
  fraction: number;
  at: number;
  png: string;
}

export interface CaptureOptions {
  outDir: string;
  baseDir?: string;
  fractions?: number[];
  width?: number;
  height?: number;
}

export async function captureRunFrames(runId: string, options: CaptureOptions): Promise<FrameShot[]> {
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const fractions = options.fractions ?? [0.5, 0.9];
  const { playable, ok, issues } = await computeRunPlayable(runId, options.baseDir);
  if (!ok) throw new Error(`${runId}：compile 未通过（${issues.length} issues）`);
  const doc = JSON.parse(playable) as {
    duration: number;
    timeline: Array<{ kind: string; nodeId?: string; sceneId: string; at: number }>;
  };
  const starts = new Map<string, number>();
  for (const event of doc.timeline) {
    if (event.kind === "show" && event.nodeId?.startsWith("scene:") && !starts.has(event.sceneId)) starts.set(event.sceneId, event.at);
  }
  const ordered = [...starts.entries()].sort((a, b) => a[1] - b[1]);
  const bundle = await build({
    entryPoints: [join(process.cwd(), "scripts", "visual-entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    logLevel: "silent",
    write: false,
  });
  const js = bundle.outputFiles[0]!.text;
  const outDir = resolve(options.outDir);
  mkdirSync(outDir, { recursive: true });
  const fontCss = stageFontsCss(outDir);
  const browser = await chromium.launch({ channel: "chrome" });
  const shots: FrameShot[] = [];
  try {
    for (const [index, [sceneId, start]] of ordered.entries()) {
      const end = ordered[index + 1]?.[1] ?? doc.duration;
      for (const fraction of fractions) {
        const at = Math.round(start + (end - start) * fraction);
        const name = `${String(index + 1).padStart(2, "0")}-${sceneId}-${Math.round(fraction * 100)}`;
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
          body { margin:0; background:#1e1e2e; font-family:${STAGE_FONT_FAMILY}; }
          #stage { position:relative; width:${width}px; height:${height}px; }
          .aniany-narration { position:absolute; left:0; right:0; bottom:10px; text-align:center; padding:0 16px; }
          ${fontCss}
        </style></head><body><div id="stage"></div>
        <script>${js}</script><script>renderAniAny(${JSON.stringify(playable)}, {at:${at}});</script></body></html>`;
        const htmlPath = join(outDir, `${name}.html`);
        writeFileSync(htmlPath, html, "utf-8");
        const png = join(outDir, `${name}.png`);
        const page = await browser.newPage({ viewport: { width, height } });
        try {
          await page.goto(`file://${htmlPath}`);
          await page.waitForSelector(".aniany-leaf", { state: "attached", timeout: 5000 });
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({ path: png, clip: { x: 0, y: 0, width, height } });
        } finally {
          await page.close();
        }
        shots.push({ runId, sceneId, fraction, at, png });
      }
    }
  } finally {
    await browser.close();
  }
  return shots;
}
