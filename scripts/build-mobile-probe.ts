/** 生成移动端 fixture 与 Web 参考图；公式的 path/bbox 来自真实排版。 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import type { KernelNode, Paint, SceneDocument, Shape } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { equationRecipe } from "@aniany/components";
import { FONT_METRICS_PROFILE, TYPE_SCALE, measureText } from "@aniany/core";
import { compileDocument, mathjaxTypesetter } from "@aniany/engine";
import { decodePlayable } from "@aniany/runtime";
import { chromium } from "playwright-core";
import { stageFontsCss } from "./lib/stage-fonts";

const APP = join(process.cwd(), "apps", "player-mobile");
const FIXTURES = join(APP, "src", "fixtures");
const REFERENCE = join(APP, "assets", "reference");

/* ---- 内核树小工具 ---- */

const paint = (...p: Paint[]): Paint[] => p;
const fill = (token: string): Paint => ({ kind: "fill", token });

function leaf(shape: Shape, paints: Paint[], id?: string): KernelNode {
  return { kind: "leaf", ...(id ? { id } : {}), shape, paint: paints };
}

function at(x: number, y: number, child: KernelNode): KernelNode {
  return { kind: "transform", matrix: { a: 1, b: 0, c: 0, d: 1, e: x, f: y }, child };
}

function label(text: string, x: number, y: number, fontSize = 13): KernelNode {
  return at(x, y, leaf({ kind: "text", runs: [{ text }], style: { fontSize } }, paint(fill("text.secondary"))));
}

function heading(text: string, x: number, y: number, fontSize = 24): KernelNode {
  return at(x, y, leaf({ kind: "text", runs: [{ text }], style: { fontSize, weight: "bold" } }, paint(fill("text.primary"))));
}

/** 测量盒：虚线边框，用来判断「画出来的东西」是否落在「compile 算出来的盒子」里。 */
function guide(width: number, height: number): KernelNode {
  return leaf(
    { kind: "rect", size: { width, height } },
    paint({ kind: "stroke", token: "line.primary", width: 1, dash: [6, 6] })
  );
}

/* ---- ① 公式：compile 已压平成 path ---- */

const FORMULA_LATEX = "\\frac{1}{2}mv^2 + \\Omega^2R\\cos\\theta = 0";
const FORMULA_X = 40;
const FORMULA_Y = 64;

function formulaSection(): KernelNode[] {
  const typeset = mathjaxTypesetter.typeset(FORMULA_LATEX);
  const size = typeset.size;
  if (!size) throw new Error("公式排版没有尺寸");
  const missing = typeset.terms.filter((t) => t.d === undefined);
  if (missing.length > 0) throw new Error(`探针公式有 term 没压平：${missing.map((t) => t.text).join(",")}`);

  return [
    label("① 公式 · compile 压平成 path（虚线框 = 排版测量的盒子）", 40, 44),
    at(FORMULA_X, FORMULA_Y, guide(size.width, size.height)),
    ...typeset.terms.map((term) =>
      at(FORMULA_X + term.bbox.x, FORMULA_Y, leaf({ kind: "path", d: term.d! }, paint(fill("text.primary")), `probe:f:${term.id}`))
    ),
  ];
}

/* ---- ② 中文 + 西文：虚线框 = 字宽表宽度 ---- */

const TEXT_LINES = ["速度为 19.6 m/s，方向向右", "中文测量：速度等于十九点六米每秒", "Latin 0123456789 +-=/()"];
const TEXT_X = 40;
const TEXT_Y = 140;
const TEXT_FONT = TYPE_SCALE.body;

function textSection(): KernelNode[] {
  const nodes: KernelNode[] = [label("② 中文 + 西文 · 虚线框 = 编译期字宽表算出的宽度", 40, 118)];
  TEXT_LINES.forEach((text, i) => {
    const y = TEXT_Y + i * 44;
    const size = measureText(text, { fontSize: TEXT_FONT });
    nodes.push(at(TEXT_X, y, guide(size.width, size.height)));
    nodes.push(
      at(TEXT_X, y, leaf({ kind: "text", runs: [{ text }], style: { fontSize: TEXT_FONT } }, paint(fill("text.primary")), `probe:t:${i}`))
    );
  });
  return nodes;
}

/* ---- ③ 描边画出：draw 0 / 0.5 / 1 ---- */

const CURVE = "M0 56 C 60 -16, 140 96, 200 32";
const DRAW_VALUES = [0, 0.5, 1] as const;
const DRAW_X = 40;
const DRAW_Y = 300;

function drawSection(): KernelNode[] {
  const nodes: KernelNode[] = [label("③ 描边画出 · draw 0 / 0.5 / 1（Skia 用 path 裁剪，不是虚线模拟）", 40, 274)];
  DRAW_VALUES.forEach((value, i) => {
    const x = DRAW_X + i * 300;
    // 幽灵线：完整路径的淡描边，用来对照 draw 到一半时缺了哪一段。
    nodes.push(at(x, DRAW_Y, leaf({ kind: "path", d: CURVE }, paint({ kind: "stroke", token: "line.primary", width: 1 }))));
    nodes.push(at(x, DRAW_Y, leaf({ kind: "path", d: CURVE }, paint({ kind: "stroke", token: "accent.primary", width: 3 }), `probe:draw:${i}`)));
    nodes.push(label(`draw=${value}`, x, DRAW_Y + 62, 15));
  });
  return nodes;
}

/* ---- ④ 组不透明度 0.5：saveLayer vs 逐叶相乘 ---- */

const OPACITY_Y = 420;
const CIRCLE = 56;

function opacityPair(id: string, x: number, groupOpacity?: number): KernelNode {
  return {
    kind: "group",
    id,
    ...(groupOpacity !== undefined ? { opacity: groupOpacity } : {}),
    children: [
      at(x, OPACITY_Y, leaf({ kind: "ellipse", size: { width: CIRCLE, height: CIRCLE } }, paint(fill("accent.primary")), `${id}:a`)),
      at(x + CIRCLE * 0.6, OPACITY_Y, leaf({ kind: "ellipse", size: { width: CIRCLE, height: CIRCLE } }, paint(fill("accent.highlight")), `${id}:b`)),
    ],
  };
}

function opacitySection(): KernelNode[] {
  return [
    label("④ 组不透明度 0.5 · 用开关切 saveLayer / 逐叶相乘，看重叠处", 40, 396),
    opacityPair("probe:alpha:half", 40, 0.5),
    opacityPair("probe:alpha:full", 260),
    label("opacity=0.5", 40, OPACITY_Y + CIRCLE + 8, 15),
    label("opacity=1（对照）", 260, OPACITY_Y + CIRCLE + 8, 15),
  ];
}

/* ---- 公式语法覆盖（矩阵） ---- */

const FORMULA_ROWS: ReadonlyArray<readonly [string, string]> = [
  ["分式 / dfrac", "\\frac{1}{2}mv^2 + \\dfrac{a}{b}"],
  ["根式（套分式）/ n 次根", "\\sqrt{\\frac{a}{b}} + \\sqrt[3]{x}"],
  ["矩阵", "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}"],
  ["方程组", "\\begin{cases} x+y=1 \\\\ x-y=3 \\end{cases}"],
  ["求和 / 积分", "\\sum_{i=1}^{n} i^2 + \\int_0^1 f(x)\\,dx"],
  ["上划线 / 下括号", "\\vec{v} + \\overline{AB} + \\underbrace{a+b}_{n}"],
  ["伸缩括号", "\\left( \\frac{a}{b} \\right)^2"],
  ["绝对值 / 集合", "|x| + \\lvert y \\rvert + \\left\\{ x \\mid x > 0 \\right\\}"],
  ["化学式", "\\ce{H2O + CO2 -> H2CO3}"],
  ["长箭头 / 度数 / 单位", "A \\xrightarrow{n} B,\\quad 30^\\circ,\\quad 50\\,\\mathrm{km/h}"],
  ["中文文本（退回 image）", "\\text{速度} = 3"],
  ["颜色 / 框选 / 取消（退回 image）", "\\boxed{42} + \\cancel{x} + \\color{red}{y}"],
];

/** 两列、每列 6 行：全部用例统一 16:9（和课件一致，手机上不跳比例）。 */
function formulaMatrix(): { root: KernelNode; height: number } {
  const children: KernelNode[] = [heading("公式语法覆盖 · 每行一种写法（右侧标注压平结果）", 40, 20, 16)];
  const columns = [FORMULA_ROWS.slice(0, 6), FORMULA_ROWS.slice(6)];
  const columnX = [40, 500];
  let bottom = 0;

  columns.forEach((rows, index) => {
    const x = columnX[index]!;
    let y = 52;
    for (const [name, latex] of rows) {
      const typeset = mathjaxTypesetter.typeset(latex);
      const height = typeset.size?.height ?? 24;
      children.push(label(name, x, y, 13));
      const top = y + 18;
      for (const term of typeset.terms) {
        const shape: Shape = term.d !== undefined
          ? { kind: "path", d: term.d }
          : { kind: "image", assetRef: term.assetRef! };
        children.push(at(x + term.bbox.x, top, leaf(shape, paint(fill("text.primary")))));
      }
      const hasImage = typeset.terms.some((term) => term.d === undefined);
      children.push(label(hasImage ? "image" : "path", x + 320, top + 4, 12));
      y += Math.max(54, height + 30);
    }
    bottom = Math.max(bottom, y);
  });

  return { root: { kind: "group", children }, height: 540 };
}

function formulasPlayable(): string {
  const { root } = formulaMatrix();
  return JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "probe-formula-matrix",
    theme: { id: "classroom" },
    scene: { root },
    timeline: [],
    duration: 1000,
    viewport: { width: 960, height: 540 },
    uiScale: 1,
  });
}

/* ---- 组装探针 ---- */

function probePlayable(): string {
  const root: KernelNode = {
    kind: "group",
    children: [...formulaSection(), ...textSection(), ...drawSection(), ...opacitySection()],
  };

  const timeline = DRAW_VALUES.map((value, i) => ({
    kind: "tween" as const,
    sceneId: "probe",
    beatId: "b1",
    nodeId: `probe:draw:${i}`,
    property: "draw" as const,
    // 恒定值：播放到任意时刻都保持这个进度，便于静止观察。
    keyframes: [
      { at: 0, value },
      { at: 16, value },
    ],
  }));

  return JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "probe-mobile-slice",
    theme: { id: "classroom" },
    scene: { root },
    timeline,
    duration: 2000,
    viewport: { width: 960, height: 540 },
    uiScale: 1,
  });
}

/* ---- 真实编译产物（推导板书） ---- */

function lessonDocument(): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "mobile-lesson",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "derivation" },
        nodes: [
          { id: "title", beatId: "b1", componentType: "text", props: { text: "01 · 平衡位置" }, layoutIntent: { region: "title" } },
          {
            id: "n-b1",
            beatId: "b1",
            componentType: "equation",
            props: { latex: "U(\\theta) = -mgR\\cos\\theta - \\frac{1}{2}m\\Omega^2R^2\\sin^2\\theta" },
          },
          {
            id: "n-b2",
            beatId: "b2",
            componentType: "equation",
            props: { latex: "\\frac{dU}{d\\theta} = mR\\sin\\theta(g - \\Omega^2R\\cos\\theta)" },
          },
          { id: "n-b3", beatId: "b3", componentType: "equation", props: { latex: "\\cos\\theta = \\frac{g}{\\Omega^2R}" } },
        ],
        beats: [
          { id: "b1", narration: { text: "先写出转动系统的势能。" }, timeline: [] },
          { id: "b2", narration: { text: "对角度求导，找平衡条件。" }, timeline: [] },
          { id: "b3", narration: { text: "由此得到临界角速度。" }, timeline: [] },
        ],
      },
    ],
  };
}

function lessonPlayable(): string {
  const artifact = compileDocument(lessonDocument(), {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components: {
      schemaVersion: "component-snapshot/1",
      id: "mobile",
      targetProfile: "web",
      components: [textRecipe("text", { implements: ["visual.text"] }), equationRecipe()],
      contentHash: "mobile",
    },
    limits: {},
    viewport: { width: 1920, height: 1080 },
  });
  const errors = artifact.issues.filter((i) => i.severity === "error");
  if (!artifact.ok || errors.length > 0) throw new Error(`编译失败：${errors.map((e) => `${e.code} ${e.message}`).join("；")}`);
  return artifact.playable;
}

/* ---- 文件 ---- */

function writeFixture(name: string, playable: string): void {
  // 先过一遍运行时解码：切片里不该出现 schema 不合法的数据。
  decodePlayable(playable);
  const size = Buffer.byteLength(playable, "utf8");
  writeFileSync(join(FIXTURES, `${name}.ts`), `/** 由 \`pnpm mobile:probe\` 生成，勿手改。${size} bytes。 */\nexport const ${name}Playable = ${JSON.stringify(playable)};\n`);
  console.log(`fixture ${name.padEnd(8)} ${(size / 1024).toFixed(1)} KB`);
}

/* ---- Web 参考图（同一份 playable，同一套渲染器） ---- */

async function referenceImage(name: string, playable: string, viewport: { width: number; height: number }, at: number): Promise<void> {
  // 复用视觉回归的临时目录（已在 .gitignore 里），不往应用目录里塞构建产物。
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
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { margin:0; background:#1e1e2e; }
    #stage { position:relative; width:${viewport.width}px; height:${viewport.height}px; }
    ${fontCss}
  </style></head><body><div id="stage"></div>
  <script>${readFileSync(bundlePath, "utf-8")}</script>
  <script>renderAniAny(${JSON.stringify(playable)}, { at: ${at} });</script></body></html>`;
  const htmlPath = join(out, `mobile-${name}.html`);
  writeFileSync(htmlPath, html, "utf-8");

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
    await page.goto(`file://${htmlPath}`);
    await page.waitForSelector(".aniany-leaf", { state: "attached" });
    await page.evaluate(() => document.fonts.ready);
    const shot = await page.screenshot({ clip: { x: 0, y: 0, ...viewport } });
    writeFileSync(join(REFERENCE, `${name}.png`), shot);
    console.log(`reference ${name} ${viewport.width}x${viewport.height} → assets/reference/${name}.png`);
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  mkdirSync(FIXTURES, { recursive: true });
  mkdirSync(REFERENCE, { recursive: true });

  const probe = probePlayable();
  const lesson = lessonPlayable();
  const formulas = formulasPlayable();
  writeFixture("probe", probe);
  writeFixture("lesson", lesson);
  writeFixture("formulas", formulas);

  await referenceImage("probe", probe, { width: 960, height: 540 }, 0);
  // 推导板书是累积的：取接近末尾的时刻，三行公式都在画面上。
  const lessonDuration = (JSON.parse(lesson) as { duration: number }).duration;
  await referenceImage("lesson", lesson, { width: 1920, height: 1080 }, Math.round(lessonDuration * 0.92));
  const formulaViewport = (JSON.parse(formulas) as { viewport: { width: number; height: number } }).viewport;
  await referenceImage("formulas", formulas, formulaViewport, 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
