/**
 * 截图回归（视觉回归）。
 *
 * 用法：
 *   pnpm visual               # 渲染并对比所有基线
 *   pnpm visual --update      # 重新生成基线
 * 依赖：pnpm exec playwright install chromium
 *
 * 三类基线各管一段：
 * - 组件：tests/visual/cases/*.ts，一个 recipe 一条（组件作者维护，本脚本自动发现）
 * - 模板：layout-*，版式模板不是组件，留在这里
 * - 课件：lesson-*，冻结运行现算，防止整条管线退化
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";
import { chromium } from "playwright-core";
import type { SceneDocument } from "@aniany/contracts";
import { paragraphRecipe } from "@aniany/components";
import { DOMAIN_PROFILES } from "@aniany/domains/profiles";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "@aniany/engine";
import { STAGE_FONT_FAMILY } from "@aniany/renderer-web";
import { recomputeRun } from "./lib/live-run";
import { stageFontsCss } from "./lib/stage-fonts";
import { defineVisualCase, type VisualCase } from "./lib/visual-case";
import { coverageReport } from "./lib/visual-coverage";

const BASE = join(process.cwd(), "tests", "visual");
const OUT = join(BASE, "__output__");
const BASELINES = join(BASE, "baselines");

/**
 * 真实课程用例：冻结运行按当前代码现算，在指定幕的 90% 处截图（入场动画已结束、还没换幕；与全片时长无关）。
 * 覆盖关系图、知识卡片、推导板书、原题标注、情景浮层与主题预设。
 */
interface LessonCase {
  name: string;
  runId: string;
  sceneId: string;
  theme?: string;
  /** 截图在幕内的时间比例；缺省 0.9。 */
  fraction?: number;
}

const LESSON_VIEWPORT = { width: 1920, height: 1080 };
const SMALL_VIEWPORT = { width: 800, height: 600 };

function lessonCases(): LessonCase[] {
  return [
    { name: "lesson-knowledge-graph", runId: "ai-1794281198444", sceneId: "scene-1" },
    { name: "lesson-knowledge-graph-blackboard", runId: "ai-1794281198444", sceneId: "scene-1", theme: "blackboard" },
    { name: "lesson-explain-flow", runId: "ai-1794281198444", sceneId: "scene-2" },
    { name: "lesson-canvas-scenario", runId: "ai-1794276886727", sceneId: "scene-2", fraction: 0.5 },
    { name: "lesson-canvas-new", runId: "run-d6838720-121f-4d50-9522-0fc913fd9616", sceneId: "scene-2", fraction: 0.5 },
    { name: "lesson-timeline-new", runId: "run-621e50a2-cc88-460b-ab38-ce60d8327435", sceneId: "scene-2", fraction: 0.9 },
    { name: "lesson-procedure-new", runId: "run-df8c73e2-b205-4517-8bd6-61ce8e1c4fab", sceneId: "scene-2", fraction: 0.5 },
    { name: "lesson-compare-new", runId: "run-5bc251e9-9f85-4b1f-98db-0e72344589fb", sceneId: "scene-2", fraction: 0.5 },
    { name: "lesson-derivation", runId: "ai-1794281359296", sceneId: "scene-3" },
    { name: "lesson-choice-board", runId: "ai-1794276963620", sceneId: "scene-2" },
    { name: "lesson-flow", runId: "ai-1794315407418", sceneId: "scene-4" },
    { name: "lesson-procedure", runId: "run-785847c0-a05a-46bc-9a48-7c1f5377a22d", sceneId: "scene-2", fraction: 0.5 },
    { name: "lesson-timeline", runId: "run-1794460752989", sceneId: "scene-2" },
    { name: "lesson-compare", runId: "run-e99d8f68-203d-4598-a35b-31b2bc63d379", sceneId: "scene-2" },
    { name: "lesson-key-condition", runId: "run-0fb03427-be6a-4563-aa70-cd5fc82763ec", sceneId: "scene-2", fraction: 0.5 },
    { name: "lesson-key-condition-conclusion", runId: "run-0fb03427-be6a-4563-aa70-cd5fc82763ec", sceneId: "scene-2", fraction: 0.97 },
  ];
}

/** 现算冻结运行，取 playable 与目标幕指定比例处的时刻（缺省 90%）。 */
async function lessonPlayable(lesson: LessonCase): Promise<{ playable: string; at: number }> {
  const { manifest, store } = await recomputeRun(lesson.runId, join(process.cwd(), "tests", "fixtures", "runs"));
  const compiled = (await store.read(manifest.outputs["compile"]!)).payload as { playable: string; ok: boolean };
  const doc = JSON.parse(compiled.playable) as { duration: number; timeline: Array<{ kind: string; nodeId?: string; sceneId: string; at: number }> };
  const starts = new Map<string, number>();
  for (const e of doc.timeline) if (e.kind === "show" && e.nodeId?.startsWith("scene:") && !starts.has(e.sceneId)) starts.set(e.sceneId, e.at);
  const ordered = [...starts.entries()].sort((a, b) => a[1] - b[1]);
  const index = ordered.findIndex(([id]) => id === lesson.sceneId);
  if (index < 0) throw new Error(`${lesson.name}：运行 ${lesson.runId} 里没有幕 ${lesson.sceneId}`);
  const start = ordered[index]![1];
  const end = ordered[index + 1]?.[1] ?? doc.duration;
  return { playable: compiled.playable, at: Math.round(start + (end - start) * (lesson.fraction ?? 0.9)) };
}

function textLayoutDoc(template: "table" | "compare" | "timeline", extra: Record<string, unknown> = {}): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: `layout-${template}`,
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template, ...extra },
        nodes: Array.from({ length: 4 }, (_, i) => ({ id: `n${i}`, componentType: "text", props: { text: `第 ${i + 1} 项：示例内容` } })),
        beats: [{ id: "b1", narration: { text: "版式示例" }, timeline: [] }],
      },
    ],
  };
}

const CASES_DIR = join(BASE, "cases");

/** 组件基线：`tests/visual/cases/*.ts` 一个文件一条，自动发现（组件作者只加文件，不改这里）。 */
async function componentCases(): Promise<VisualCase[]> {
  if (!existsSync(CASES_DIR)) return [];
  const out: VisualCase[] = [];
  const names = new Set<string>();
  for (const file of readdirSync(CASES_DIR).filter((name) => name.endsWith(".ts")).sort()) {
    const module = (await import(pathToFileURL(join(CASES_DIR, file)).href)) as { default: VisualCase | VisualCase[] };
    for (const item of Array.isArray(module.default) ? module.default : [module.default]) {
      if (names.has(item.name)) throw new Error(`组件基线重名：${item.name}（${file}）`);
      names.add(item.name);
      out.push(item);
    }
  }
  return out;
}

/** 模板基线：版式模板不是组件，留在设计系统这一侧维护（4 个文本节点，看排版）。 */
function layoutCases(): VisualCase[] {
  return [
    { name: "layout-table", document: textLayoutDoc("table", { columns: 2 }), components: layoutSnapshot() },
    { name: "layout-compare", document: textLayoutDoc("compare"), components: layoutSnapshot() },
    { name: "layout-timeline", document: textLayoutDoc("timeline"), components: layoutSnapshot() },
  ];
}

function layoutSnapshot(): VisualCase["components"] {
  return defineVisualCase({ name: "layout", nodes: [], recipes: [paragraphRecipe("text")] }).components;
}

async function main(): Promise<void> {
  const update = process.argv.includes("--update");
  mkdirSync(OUT, { recursive: true });
  mkdirSync(BASELINES, { recursive: true });
  const fontCss = stageFontsCss(OUT);

  const bundlePath = join(OUT, "visual-bundle.js");
  await build({
    entryPoints: [join(process.cwd(), "scripts", "visual-entry.ts")],
    outfile: bundlePath,
    bundle: true,
    format: "iife",
    platform: "browser",
    logLevel: "silent",
  });

  const cases = [...(await componentCases()), ...layoutCases()];
  // 需求侧来自所有已注册的领域 profile：新增 profile 自动纳入，不用改这里。
  const coverage = coverageReport(
    DOMAIN_PROFILES.map((profile) => ({ name: profile.id, components: profile.components.components, catalog: profile.visualCatalog })),
    cases
  );

  const katexCss = readFileSync(join(process.cwd(), "packages/renderer-web/node_modules/katex/dist/katex.min.css"), "utf-8");
  const browser = await chromium.launch({ channel: "chrome" });
  let failed = false;

  try {
    const shots: Array<{
      name: string;
      playable: string;
      viewport: { width: number; height: number };
      render: { at?: number; theme?: string; actions?: unknown[] };
    }> = [];
    for (const visualCase of cases) {
      const compiled = compileDocument(visualCase.document, {
        themePreset: "classroom",
        measurerProfile: FONT_METRICS_PROFILE,
        layoutEngine: { id: "stack", version: "1" },
        components: visualCase.components,
        limits: {},
        ...(visualCase.viewport ? { viewport: visualCase.viewport } : {}),
      });
      if (!compiled.ok) {
        console.error(`编译失败：${visualCase.name}`);
        console.error(compiled.issues.map((i) => `- ${i.code}: ${i.message}`).join("\n"));
        failed = true;
        continue;
      }
      shots.push({
        name: visualCase.name,
        playable: compiled.playable,
        viewport: visualCase.viewport ?? SMALL_VIEWPORT,
        render: {
          ...(visualCase.at !== undefined ? { at: visualCase.at } : {}),
          ...(visualCase.actions ? { actions: visualCase.actions } : {}),
        },
      });
    }
    for (const lesson of lessonCases()) {
      const { playable, at } = await lessonPlayable(lesson);
      shots.push({ name: lesson.name, playable, viewport: LESSON_VIEWPORT, render: { at, ...(lesson.theme ? { theme: lesson.theme } : {}) } });
    }

    for (const visualCase of shots) {
      const { width: vw, height: vh } = visualCase.viewport;
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        body { margin:0; background:#1e1e2e; font-family:${STAGE_FONT_FAMILY}; }
        #stage { position:relative; width:${vw}px; height:${vh}px; }
        ${fontCss}
        ${katexCss}
      </style></head><body><div id="stage"></div>
      <script>${readFileSync(bundlePath, "utf-8")}</script>
      <script>renderAniAny(${JSON.stringify(visualCase.playable)}, ${JSON.stringify(visualCase.render)});</script></body></html>`;

      const htmlPath = join(OUT, `${visualCase.name}.html`);
      writeFileSync(htmlPath, html, "utf-8");

      const page = await browser.newPage({ viewport: { width: vw, height: vh } });
      await page.goto(`file://${htmlPath}`);
      await page.waitForSelector(".aniany-leaf", { state: "attached" });
      await page.evaluate(() => document.fonts.ready);
      const shot = await page.screenshot({ clip: { x: 0, y: 0, width: vw, height: vh } });
      await page.close();

      const baselinePath = join(BASELINES, `${visualCase.name}.png`);
      if (update) {
        writeFileSync(baselinePath, shot);
        console.log(`已更新基线：${baselinePath}`);
        continue;
      }

      if (!existsSync(baselinePath)) {
        console.error(`缺少基线 ${baselinePath}，请先运行 pnpm visual --update`);
        failed = true;
        continue;
      }

      const baseline = PNG.sync.read(readFileSync(baselinePath));
      const actual = PNG.sync.read(shot);
      const { width, height } = baseline;
      if (width !== actual.width || height !== actual.height) {
        console.error(`视觉回归失败：${visualCase.name}，尺寸 ${width}x${height} → ${actual.width}x${actual.height}`);
        failed = true;
        continue;
      }
      const diff = new PNG({ width, height });
      const mismatched = pixelmatch(baseline.data, actual.data, diff.data, width, height, { threshold: 0.1 });
      if (mismatched > 0) {
        writeFileSync(join(OUT, `${visualCase.name}-diff.png`), PNG.sync.write(diff));
        console.error(`视觉回归失败：${visualCase.name}，${mismatched} 像素不一致`);
        failed = true;
      } else {
        console.log(`视觉回归通过：${visualCase.name}`);
      }
    }
  } finally {
    await browser.close();
  }

  // 覆盖率只报告，不默认失败：`--strict` 用于 CI 门禁。缺的能力是给组件作者的任务清单。
  console.log(
    `\n组件基线覆盖：${coverage.covered.length} 已覆盖 / ${coverage.missing.length} 缺 / ${coverage.excluded.length} 不适用`
  );
  for (const item of coverage.missing) console.log(`  缺 ${item.capability}（${item.summary}）`);
  for (const item of coverage.excluded) console.log(`  不适用 ${item.capability}：${item.reason}`);
  if (process.argv.includes("--strict") && coverage.missing.length > 0) failed = true;

  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
