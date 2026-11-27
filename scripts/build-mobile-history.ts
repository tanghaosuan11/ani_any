/** 从 ai-runs 历史里现算真实课件，生成移动端 fixture 与 Web 参考图。 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { decodePlayable } from "@aniany/runtime";
import { chromium } from "playwright-core";
import { computeRunPlayable } from "./lib/live-run";
import { stageFontsCss } from "./lib/stage-fonts";

const APP = join(process.cwd(), "apps", "player-mobile");
const FIXTURES = join(APP, "src", "fixtures");
const REFERENCE = join(APP, "assets", "reference");

const RUNS = [
  { runId: "run-1794461073908", slug: "plot", title: "函数图像", note: "正弦曲线 / 坐标轴 / 端点" },
  { runId: "run-1794460593439", slug: "timeline", title: "时间轴", note: "结构化版式 / 时间轴卡片" },
  { runId: "run-1794460474593", slug: "physics", title: "物理综合", note: "受力图 + 电路图" },
  { runId: "run-1794277477298", slug: "algebra", title: "推导板书", note: "解方程 / 逐项推导" },
] as const;

interface PlayableDoc {
  duration: number;
  timeline: Array<{ kind: string; sceneId?: string; nodeId?: string; at: number }>;
  viewport?: { width: number; height: number };
}

/** 最后一幕的 90% 处：入场动画结束、还没切走，画面内容最完整。 */
function sceneTime(doc: PlayableDoc): number {
  const starts = new Map<string, number>();
  for (const entry of doc.timeline) {
    if (entry.kind === "show" && entry.nodeId?.startsWith("scene:") && entry.sceneId && !starts.has(entry.sceneId)) {
      starts.set(entry.sceneId, entry.at);
    }
  }
  const ordered = [...starts.entries()].sort((a, b) => a[1] - b[1]);
  const last = ordered[ordered.length - 1];
  if (!last) return Math.round(doc.duration * 0.9);
  const start = last[1];
  return Math.round(start + (doc.duration - start) * 0.9);
}

function stats(playable: string): { nodes: number; paints: string; bytes: number } {
  const doc = JSON.parse(playable) as { scene: { root: unknown }; ui?: { root: unknown } };
  let nodes = 0;
  const paints = new Map<string, number>();
  const walk = (node: unknown): void => {
    const n = node as { kind?: string; child?: unknown; children?: unknown[]; paint?: Array<{ kind: string }> };
    if (!n?.kind) return;
    nodes++;
    if (n.kind === "transform") return walk(n.child);
    if (n.kind === "group") {
      for (const child of n.children ?? []) walk(child);
      return;
    }
    for (const paint of n.paint ?? []) paints.set(paint.kind, (paints.get(paint.kind) ?? 0) + 1);
  };
  walk(doc.scene.root);
  if (doc.ui) walk(doc.ui.root);
  return { nodes, paints: [...paints].map(([k, v]) => `${k}×${v}`).join(" "), bytes: Buffer.byteLength(playable, "utf8") };
}

async function referenceImage(names: Array<{ slug: string; playable: string; at: number; viewport: { width: number; height: number } }>): Promise<void> {
  const out = join(process.cwd(), "tests", "visual", "__output__");
  const bundlePath = join(out, "mobile-bundle.js");
  await build({
    entryPoints: [join(process.cwd(), "scripts", "visual-entry.ts")],
    outfile: bundlePath,
    bundle: true,
    format: "iife",
    platform: "browser",
    logLevel: "silent",
  });
  const fontCss = stageFontsCss(out);
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const item of names) {
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        body { margin:0; background:#1e1e2e; }
        #stage { position:relative; width:${item.viewport.width}px; height:${item.viewport.height}px; }
        ${fontCss}
      </style></head><body><div id="stage"></div>
      <script>${readFileSync(bundlePath, "utf-8")}</script>
      <script>renderAniAny(${JSON.stringify(item.playable)}, { at: ${item.at} });</script></body></html>`;
      const htmlPath = join(out, `mobile-history-${item.slug}.html`);
      writeFileSync(htmlPath, html, "utf-8");

      // 参考图只需看清排版，用 1x；2x 会让每张 1920×1080 的课件变成几百 KB 的安装包体积。
      const page = await browser.newPage({ viewport: item.viewport, deviceScaleFactor: 1 });
      await page.goto(`file://${htmlPath}`);
      await page.waitForSelector(".aniany-leaf", { state: "attached" });
      await page.evaluate(() => document.fonts.ready);
      const shot = await page.screenshot({ clip: { x: 0, y: 0, ...item.viewport } });
      await page.close();
      writeFileSync(join(REFERENCE, `history-${item.slug}.png`), shot);
      console.log(`reference history-${item.slug} ${item.viewport.width}x${item.viewport.height}`);
    }
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  mkdirSync(FIXTURES, { recursive: true });
  mkdirSync(REFERENCE, { recursive: true });

  const generated: Array<{ slug: string; title: string; note: string; playable: string; at: number; viewport: { width: number; height: number } }> = [];
  for (const run of RUNS) {
    const live = await computeRunPlayable(run.runId);
    if (!live.ok) throw new Error(`${run.runId} 编译未通过：${live.issues.map((i) => i.message).join("；")}`);
    decodePlayable(live.playable);
    const doc = JSON.parse(live.playable) as PlayableDoc;
    const viewport = doc.viewport ?? { width: 1920, height: 1080 };
    const info = stats(live.playable);
    const at = sceneTime(doc);
    generated.push({ ...run, playable: live.playable, at, viewport });

    const varName = `history${run.slug[0]!.toUpperCase()}${run.slug.slice(1)}Playable`;
    writeFileSync(
      join(FIXTURES, `history-${run.slug}.ts`),
      `/** 由 \`pnpm mobile:history\` 从 ${run.runId} 现算生成，勿手改。 */\nexport const ${varName} = ${JSON.stringify(live.playable)};\n`
    );
    console.log(`${run.slug.padEnd(9)} ${(info.bytes / 1024).toFixed(0).padStart(4)} KB  ${String(info.nodes).padStart(4)} 节点  视图 ${viewport.width}x${viewport.height}  ${info.paints}`);
  }

  writeFileSync(
    join(FIXTURES, "history.ts"),
    `/** 由 \`pnpm mobile:history\` 生成，勿手改。 */
${generated.map((g) => `import { history${g.slug[0]!.toUpperCase()}${g.slug.slice(1)}Playable } from "./history-${g.slug}";`).join("\n")}

export const HISTORY_CASES = [
${generated
  .map(
    (g) =>
      `  { id: "${g.slug}", title: "${g.title}", note: "${g.note}", playable: history${g.slug[0]!.toUpperCase()}${g.slug.slice(1)}Playable },`
  )
  .join("\n")}
];
`
  );
  writeFileSync(
    join(FIXTURES, "history-reference.ts"),
    `/** 由 \`pnpm mobile:history\` 生成，勿手改。参考图只给 App 用，测试不要引这个文件。 */
export const HISTORY_REFERENCE: Record<string, number> = {
${generated.map((g) => `  "${g.slug}": require("../../assets/reference/history-${g.slug}.png"),`).join("\n")}
};
`
  );

  await referenceImage(generated);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
