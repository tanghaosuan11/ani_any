/** 只读 seek 探针：在 playable 的每个 beat 起点 seek 并截图，检查是否可重建/非空白。 */
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { PNG } from "pngjs";
import { STAGE_FONT_FAMILY } from "@aniany/renderer-web";
import { stageFontsCss } from "./lib/stage-fonts";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const playablePath = arg("--playable");
if (!playablePath) {
  console.error("用法：pnpm director:seek --playable <file> [--out dir] [--width 1920] [--height 1080]");
  process.exit(1);
}
const out = arg("--out") ?? join("ai-runs", "seek-probe");
const width = Number(arg("--width") ?? 1920);
const height = Number(arg("--height") ?? 1080);
const playable = readFileSync(playablePath, "utf-8");
const doc = JSON.parse(playable) as {
  duration: number;
  timeline: Array<{ kind: string; sceneId: string; beatId: string; at: number; duration: number }>;
};
const beats = new Map<string, { sceneId: string; beatId: string; at: number }>();
for (const event of doc.timeline) {
  if (event.kind !== "narration") continue;
  const key = `${event.sceneId}:${event.beatId}`;
  if (!beats.has(key)) beats.set(key, { sceneId: event.sceneId, beatId: event.beatId, at: event.at + Math.min(300, event.duration / 2) });
}
const bundle = await build({
  entryPoints: [join(process.cwd(), "scripts", "visual-entry.ts")],
  bundle: true,
  format: "iife",
  platform: "browser",
  logLevel: "silent",
  write: false,
});
const js = bundle.outputFiles[0]!.text;
const fontCss = stageFontsCss(out);
const browser = await chromium.launch({ channel: "chrome" });
mkdirSync(out, { recursive: true });
const rows: Array<{ sceneId: string; beatId: string; at: number; pass: boolean; pixels?: number; error?: string }> = [];
try {
  for (const [index, beat] of [...beats.values()].entries()) {
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;background:#1e1e2e;font-family:${STAGE_FONT_FAMILY}}#stage{position:relative;width:${width}px;height:${height}px}.aniany-narration{position:absolute;left:0;right:0;bottom:10px;text-align:center;padding:0 16px}${fontCss}</style></head><body><div id="stage"></div><script>${js}</script><script>renderAniAny(${JSON.stringify(playable)}, {at:${beat.at}});</script></body></html>`;
    const htmlPath = join(out, `seek-${index}.html`);
    writeFileSync(htmlPath, html, "utf-8");
    const page = await browser.newPage({ viewport: { width, height } });
    try {
      await page.goto(`file://${resolve(htmlPath)}`);
      await page.waitForSelector(".aniany-leaf", { state: "attached", timeout: 5000 });
      await page.evaluate(() => document.fonts.ready);
      const shot = await page.screenshot({ clip: { x: 0, y: 0, width, height } });
      writeFileSync(join(out, `${String(index + 1).padStart(2, "0")}-${beat.beatId}.png`), shot);
      const png = PNG.sync.read(shot);
      const bg = { r: png.data[0]!, g: png.data[1]!, b: png.data[2]! };
      let pixels = 0;
      for (let i = 0; i < png.data.length; i += 4) {
        const dr = png.data[i]! - bg.r;
        const dg = png.data[i + 1]! - bg.g;
        const db = png.data[i + 2]! - bg.b;
        if (dr * dr + dg * dg + db * db > 100) pixels++;
      }
      rows.push({ ...beat, pass: pixels >= 100, pixels });
    } catch (error) {
      rows.push({ ...beat, pass: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
const failed = rows.filter((row) => !row.pass).length;
writeFileSync(join(out, "report.json"), `${JSON.stringify({ schemaVersion: "director-seek-probe/1", playable: playablePath, beats: rows.length, failed, rows }, null, 2)}\n`, "utf-8");
console.log(`seek: ${rows.length - failed}/${rows.length} pass → ${out}/report.json`);
if (failed > 0) process.exitCode = 1;
