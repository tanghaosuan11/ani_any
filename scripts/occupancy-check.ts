/**
 * 视觉占比诊断：按幕 90% 渲染，量每个 Scene 节点的实际可见 bbox。
 *
 * 用法：
 *   pnpm visual:occupancy --runs id1,id2 [--out report.json] [--width 1920 --height 1080]
 */
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { STAGE_FONT_FAMILY } from "@aniany/renderer-web";
import { recomputeRun } from "./lib/live-run";
import { stageFontsCss } from "./lib/stage-fonts";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const ids = (arg("--runs") ?? "").split(",").filter(Boolean);
if (ids.length === 0) {
  console.error("用法：pnpm visual:occupancy --runs id1,id2 [--out report.json] [--width 1920 --height 1080]");
  process.exit(1);
}
const width = Number(arg("--width") ?? 1920);
const height = Number(arg("--height") ?? 1080);
const out = arg("--out") ?? join("ai-runs", `occupancy-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
const outDir = out.slice(0, Math.max(0, out.lastIndexOf("/")));
const bundle = await build({
  entryPoints: [join(process.cwd(), "scripts", "visual-entry.ts")],
  bundle: true,
  format: "iife",
  platform: "browser",
  logLevel: "silent",
  write: false,
});
const js = bundle.outputFiles[0]!.text;
const fontCss = stageFontsCss(outDir || "ai-runs");
const browser = await chromium.launch({ channel: "chrome" });

interface NodeOccupancy {
  id: string;
  componentType: string;
  region?: string;
  visibleLeaves: number;
  left: number;
  top: number;
  width: number;
  height: number;
  widthRatio: number;
  heightRatio: number;
  areaRatio: number;
}

interface SceneOccupancy {
  runId: string;
  sceneId: string;
  at: number;
  layout: string;
  nodes: NodeOccupancy[];
}

const report: SceneOccupancy[] = [];
try {
  for (const runId of ids) {
    const { manifest, store } = await recomputeRun(runId);
    const stagingRef = manifest.outputs["staging"];
    const compileRef = manifest.outputs["compile"];
    if (!stagingRef || !compileRef) {
      console.log(`${runId} | 跳过：缺少 staging/compile`);
      continue;
    }
    const representation = (await store.read(stagingRef)).payload as {
      document: { scenes: Array<{ id: string; layout: { template: string }; nodes: Array<{ id: string; componentType: string; layoutIntent?: { region?: string } }> }> };
    };
    const playable = JSON.parse(((await store.read(compileRef)).payload as { playable: string }).playable) as {
      duration: number;
      timeline: Array<{ kind: string; nodeId?: string; sceneId: string; at: number }>;
    };
    const starts = new Map<string, number>();
    for (const entry of playable.timeline) {
      if (entry.kind === "show" && entry.nodeId?.startsWith("scene:") && !starts.has(entry.sceneId)) starts.set(entry.sceneId, entry.at);
    }
    const ordered = [...starts.entries()].sort((a, b) => a[1] - b[1]);
    for (const [index, [sceneId, start]] of ordered.entries()) {
      const scene = representation.document.scenes.find((candidate) => candidate.id === sceneId);
      if (!scene) continue;
      const end = ordered[index + 1]?.[1] ?? playable.duration;
      const at = Math.round(start + (end - start) * 0.9);
      const sceneNodes = scene.nodes.map((node) => ({
        id: node.id,
        componentType: node.componentType,
        ...(node.layoutIntent?.region ? { region: node.layoutIntent.region } : {}),
      }));
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;background:#1e1e2e;font-family:${STAGE_FONT_FAMILY}}#stage{position:relative;width:${width}px;height:${height}px}.aniany-narration{position:absolute;left:0;right:0;bottom:10px;text-align:center;padding:0 16px}${fontCss}</style></head><body><div id="stage"></div><script>${js}</script><script>renderAniAny(${JSON.stringify(JSON.stringify(playable))}, {at:${at}});</script></body></html>`;
      const htmlPath = join(outDir || "ai-runs", `occupancy-${runId}-${sceneId}.html`);
      mkdirSync(outDir || "ai-runs", { recursive: true });
      writeFileSync(htmlPath, html, "utf-8");
      const page = await browser.newPage({ viewport: { width, height } });
      try {
        await page.goto(`file://${resolve(htmlPath)}`);
        await page.waitForSelector(".aniany-leaf", { state: "attached", timeout: 5000 });
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => {
          (globalThis as unknown as { __name?: (fn: unknown) => unknown }).__name ??= (fn) => fn;
        });
        const measured = await page.evaluate(
          ({ nodes, width, height, sceneId }) => {
            const stage = document.getElementById("stage")!;
            const stageRect = stage.getBoundingClientRect();
            const visible = (el: Element): boolean => {
              for (let current: Element | null = el; current; current = current.parentElement) {
                const style = getComputedStyle(current);
                if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
              }
              return true;
            };
            return nodes.map((node) => {
              const root = document.querySelector(`[data-id="${sceneId}:${node.id}"]`);
              if (!root || !visible(root)) {
                return { ...node, visibleLeaves: 0, left: 0, top: 0, width: 0, height: 0, widthRatio: 0, heightRatio: 0, areaRatio: 0 };
              }
              const leaves = [root, ...root.querySelectorAll(".aniany-leaf")].filter(
                (el, index, list) => list.indexOf(el) === index && visible(el)
              );
              const rects = leaves
                .map((el) => el.getBoundingClientRect())
                .filter((rect) => rect.width > 0 && rect.height > 0)
                .map((rect) => ({
                  left: rect.left - stageRect.left,
                  top: rect.top - stageRect.top,
                  right: rect.right - stageRect.left,
                  bottom: rect.bottom - stageRect.top,
                }));
              if (rects.length === 0) {
                return { ...node, visibleLeaves: 0, left: 0, top: 0, width: 0, height: 0, widthRatio: 0, heightRatio: 0, areaRatio: 0 };
              }
              const left = Math.min(...rects.map((rect) => rect.left));
              const top = Math.min(...rects.map((rect) => rect.top));
              const right = Math.max(...rects.map((rect) => rect.right));
              const bottom = Math.max(...rects.map((rect) => rect.bottom));
              const w = Math.max(0, right - left);
              const h = Math.max(0, bottom - top);
              return {
                ...node,
                visibleLeaves: rects.length,
                left: Math.round(left),
                top: Math.round(top),
                width: Math.round(w),
                height: Math.round(h),
                widthRatio: Number((w / width).toFixed(3)),
                heightRatio: Number((h / height).toFixed(3)),
                areaRatio: Number(((w * h) / (width * height)).toFixed(3)),
              };
            });
          },
          { nodes: sceneNodes, width, height, sceneId }
        );
        report.push({ runId, sceneId, at, layout: scene.layout.template, nodes: measured });
        for (const node of measured) {
          console.log(
            `${runId.slice(0, 12)} ${sceneId} ${node.componentType.padEnd(20)} area=${node.areaRatio.toFixed(2)} ` +
              `size=${node.width}x${node.height} at=${node.left},${node.top} leaves=${node.visibleLeaves}`
          );
        }
      } finally {
        await page.close();
      }
    }
  }
  } finally {
    await browser.close();
  }
  mkdirSync(outDir || "ai-runs", { recursive: true });
  writeFileSync(out, JSON.stringify(report, null, 2), "utf-8");
  console.log(`report: ${out}`);
