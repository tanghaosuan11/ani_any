/**
 * 生成一个可交互的 demo 页面：电路 / 力学 / 单车，三个 canvas 同时循环播放。
 *
 * 用法：pnpm demo
 * 输出：tests/visual/__output__/demo.html（gitignore），并尝试用系统浏览器打开。
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { STAGE_FONT_FAMILY } from "@aniany/renderer-web";
import { compileDiagramExample } from "./lib/demo-compile";
import { diagramExamples } from "./lib/diagram-examples";
import { stageFontsCss } from "./lib/stage-fonts";

const OUT = join(process.cwd(), "tests", "visual", "__output__");
const VIEWPORT = { width: 560, height: 360 };

// 编译壳与 pnpm build:demo 共用；这里是小视口演示页，画布上限跟视口一致。
const compiled = diagramExamples.map((example) => ({
  ...example,
  ...compileDiagramExample(example, {
    viewport: VIEWPORT,
    documentId: "demo",
    snapshotId: "cs",
    limits: { canvasWidth: VIEWPORT.width, canvasHeight: VIEWPORT.height },
  }),
}));
const circuit = compiled.find((example) => example.id === "circuit")!;
const mechanics = compiled.find((example) => example.id === "mechanics")!;
const bicycle = compiled.find((example) => example.id === "bicycle")!;

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const fontCss = stageFontsCss(OUT);
  const bundlePath = join(OUT, "demo-bundle.js");
  await build({
    entryPoints: [join(process.cwd(), "scripts", "demo-entry.ts")],
    outfile: bundlePath,
    bundle: true,
    format: "iife",
    platform: "browser",
    logLevel: "silent",
  });

  const html = `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>AniAny 组件示例</title><style>
    :root { color-scheme: dark; }
    body { margin: 0; padding: 24px; background: #14141f; color: #e8e8f0; font-family: ${STAGE_FONT_FAMILY}; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    p.hint { margin: 0 0 20px; color: #9a9ab0; font-size: 13px; }
    .grid { display: flex; flex-wrap: wrap; gap: 20px; }
    .card { background: #1b1b2a; border: 1px solid #2f2f44; border-radius: 12px; padding: 12px; }
    .card h2 { font-size: 15px; margin: 0 0 10px; color: #cfd2e6; font-weight: 600; }
    .stage { position: relative; width: ${VIEWPORT.width}px; height: ${VIEWPORT.height}px; border-radius: 8px; overflow: hidden; }
    .aniany-narration { position: absolute; left: 0; right: 0; bottom: 10px; text-align: center; padding: 0 16px; }
    ${fontCss}
  </style></head><body>
    <h1>AniAny 组件示例</h1>
    <p class="hint">电路（虚线电流）/ 力学（滚动 + 力矢量）/ 单车（车轮与曲柄旋转），三个示例循环播放。</p>
    <div class="grid">
      <div class="card"><h2>电路：电流沿导线流动</h2><div class="stage" id="stage-circuit"></div></div>
      <div class="card"><h2>力学：滚动 + 力矢量</h2><div class="stage" id="stage-mechanics"></div></div>
      <div class="card"><h2>单车：轮子与曲柄旋转</h2><div class="stage" id="stage-bicycle"></div></div>
    </div>
    <script>${readFileSync(bundlePath, "utf-8")}</script>
    <script>
      mountAniAny("stage-circuit", ${JSON.stringify(circuit.playable)});
      mountAniAny("stage-mechanics", ${JSON.stringify(mechanics.playable)});
      mountAniAny("stage-bicycle", ${JSON.stringify(bicycle.playable)});
    </script>
  </body></html>`;

  const htmlPath = join(OUT, "demo.html");
  writeFileSync(htmlPath, html, "utf-8");
  console.log(`demo 已生成：${htmlPath}`);
  console.log(`电路时长 ${Math.round(circuit.duration)}ms，力学 ${Math.round(mechanics.duration)}ms，单车 ${Math.round(bicycle.duration)}ms`);

  if (process.platform === "darwin") {
    spawn("open", [htmlPath], { stdio: "ignore", detached: true }).unref();
    console.log("已尝试用默认浏览器打开。");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
