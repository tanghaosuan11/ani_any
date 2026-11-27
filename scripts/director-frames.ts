/** 只读截图：把 playable 或 run 在每幕 90% 处截图，供人工/视觉检查。 */
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { STAGE_FONT_FAMILY } from "@aniany/renderer-web";
import { computeRunPlayable } from "./lib/live-run";
import { stageFontsCss } from "./lib/stage-fonts";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const ids = (arg("--runs") ?? "").split(",").filter(Boolean);
const playablePath = arg("--playable");
if (ids.length === 0 && !playablePath) {
  console.error("用法：pnpm director:frames --runs id1,id2 | --playable file [--id label] [--out dir]");
  process.exit(1);
}
const label = arg("--id") ?? "playable";
const out = arg("--out") ?? "ai-runs/frames";
const width = Number(arg("--width") ?? 1920);
const height = Number(arg("--height") ?? 1080);
/** 显式时刻：幕内浮层只出现一小段，按幕 90% 截图容易错过。 */
const atArg = arg("--at");
const explicitAt = atArg === undefined ? undefined : Number(atArg);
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

async function capture(playable: string, name: string): Promise<void> {
  const doc = JSON.parse(playable) as {
    duration: number;
    timeline: Array<{ kind: string; nodeId?: string; sceneId: string; at: number }>;
  };
  const starts = new Map<string, number>();
  for (const event of doc.timeline) {
    if (event.kind === "show" && event.nodeId?.startsWith("scene:") && !starts.has(event.sceneId)) {
      starts.set(event.sceneId, event.at);
    }
  }
  const ordered = [...starts.entries()].sort((a, b) => a[1] - b[1]);
  const dir = join(out, name);
  mkdirSync(dir, { recursive: true });
  const shots: Array<[string, number]> = explicitAt !== undefined
    ? [[`at-${explicitAt}`, explicitAt]]
    : ordered.map(([sceneId, start], index) => [
        `${index + 1}-${sceneId}`,
        Math.round(start + ((ordered[index + 1]?.[1] ?? doc.duration) - start) * 0.9),
      ]);
  for (const [fileName, at] of shots) {
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;background:#1e1e2e;font-family:${STAGE_FONT_FAMILY}}#stage{position:relative;width:${width}px;height:${height}px}.aniany-narration{position:absolute;left:0;right:0;bottom:10px;text-align:center;padding:0 16px}${fontCss}</style></head><body><div id="stage"></div><script>${js}</script><script>renderAniAny(${JSON.stringify(playable)}, {at:${at}});</script></body></html>`;
    const htmlPath = join(dir, `shot-${fileName}.html`);
    writeFileSync(htmlPath, html, "utf-8");
    const page = await browser.newPage({ viewport: { width, height } });
    try {
      await page.goto(`file://${resolve(htmlPath)}`);
      await page.waitForSelector(".aniany-leaf", { state: "attached", timeout: 5000 });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(dir, `${fileName}.png`), clip: { x: 0, y: 0, width, height } });
    } finally {
      await page.close();
    }
    console.log(`${name.slice(0, 12)} | ${fileName}.png`);
  }
}

try {
  if (playablePath) await capture(readFileSync(playablePath, "utf-8"), label);
  for (const runId of ids) {
    const { playable, ok } = await computeRunPlayable(runId);
    if (!ok) {
      console.log(`${runId} | 跳过：compile not ok`);
      continue;
    }
    await capture(playable, runId);
  }
} finally {
  await browser.close();
}
