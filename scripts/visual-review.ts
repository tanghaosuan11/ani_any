/**
 * 视觉评审：真实渲染运行帧；--score 用 VisionModel 看帧，--audit 用 ChatModel 审布局结构。
 * 默认只出帧，不调用模型。只读运行，不进入生产阶段。
 *
 * 用法：pnpm review:visual <runId...> [--fixtures] [--out dir] [--fractions 0.5,0.9] [--score|--audit]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRuntimeModels } from "./lib/llm";
import { captureRunFrames, type FrameShot } from "./lib/lesson-frames";
import { AI_RUNS_DIR } from "./lib/run-history";
import { describeRun, LAYOUT_PROMPT, ReviewSchema, VISION_PROMPT, type LayoutDescription, type Review } from "./lib/visual-review";

const args = process.argv.slice(2);
const score = args.includes("--score");
const audit = args.includes("--audit");
const fixtures = args.includes("--fixtures");
const arg = (name: string): string | undefined => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const valueFlags = new Set(["--out", "--fractions"]);
const runIds = args.filter((value, index) => !value.startsWith("--") && !(valueFlags.has(args[index - 1] ?? "") && index > 0));
if (runIds.length === 0) {
  console.error("用法：pnpm review:visual <runId...> [--fixtures] [--out dir] [--fractions 0.5,0.9] [--score|--audit]");
  process.exit(1);
}

const outDir = resolve(arg("--out") ?? join(AI_RUNS_DIR, "visual-review"));
const baseDir = fixtures ? join(process.cwd(), "tests", "fixtures", "runs") : AI_RUNS_DIR;
const fractions = (arg("--fractions") ?? "0.5,0.9")
  .split(",")
  .map((value) => Number(value))
  .filter((value) => Number.isFinite(value) && value > 0 && value < 1);
mkdirSync(outDir, { recursive: true });

const shots: FrameShot[] = [];
for (const runId of runIds) {
  console.log(`${runId}：渲染帧…`);
  try {
    shots.push(...(await captureRunFrames(runId, { outDir: join(outDir, runId), baseDir, fractions })));
  } catch (error) {
    console.error(`${runId}：${error instanceof Error ? error.message : String(error)}`);
  }
}

const results: Array<{ shot: FrameShot; review?: Review; error?: string }> = shots.map((shot) => ({ shot }));
const audits: Array<{ runId: string; description?: LayoutDescription; review?: Review; error?: string }> = [];
const models = score || audit ? createRuntimeModels() : undefined;
if (score && models) {
  if (!models.vision) {
    console.error("当前模型没有识图能力，跳过帧评分。需要 ANIANY_API_KEY + ANIANY_VISION_MODEL。");
  } else {
    for (const result of results) {
      try {
        const image = readFileSync(result.shot.png);
        const reviewed = await models.vision.read({
          image: { data: new Uint8Array(image), mime: "image/png" },
          prompt: VISION_PROMPT,
          schema: ReviewSchema,
        });
        result.review = ReviewSchema.parse(reviewed.parsed ?? JSON.parse(reviewed.text));
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
      }
    }
  }
}
if (audit && models) {
  for (const runId of runIds) {
    try {
      const description = await describeRun(runId, baseDir);
      const result = await models.chat.generate({
        system: LAYOUT_PROMPT,
        user: JSON.stringify(description, null, 2),
        schema: ReviewSchema,
      });
      audits.push({ runId, description, review: ReviewSchema.parse(result.parsed ?? JSON.parse(result.text)) });
    } catch (error) {
      audits.push({ runId, error: error instanceof Error ? error.message : String(error) });
    }
  }
}

const markdown = [
  "# 视觉评审",
  "",
  `- 运行：${runIds.join("、")}`,
  `- 帧数：${shots.length}`,
  `- 帧评分：${score ? "开启" : "关闭"}`, 
  `- 布局审计：${audit ? "开启" : "关闭"}`,
  "",
  ...results.flatMap(({ shot, review, error }) => [
    `## ${shot.runId} / ${shot.sceneId} / ${Math.round(shot.fraction * 100)}%`,
    "",
    `![frame](${shot.png})`,
    "",
    ...(review
      ? [
          `- 分数：${review.score} / 5`,
          `- 锚点：${review.anchor}`,
          `- 焦点：${review.focus}`,
          `- 参考层：${review.reference}`,
          `- 复读字幕：${review.narrationRepeat ? "是" : "否"}`,
          ...(review.detailsOnlyInSubtitles.length > 0 ? [`- 只在字幕里的信息：${review.detailsOnlyInSubtitles.join("；")}`] : []),
          ...(review.issues.length > 0 ? [`- 问题：${review.issues.join("；")}`] : []),
          ...(review.suggestions.length > 0 ? [`- 建议：${review.suggestions.join("；")}`] : []),
        ]
      : []),
    ...(error ? [`- 评分失败：${error}`] : []),
    "",
  ]),
  ...audits.flatMap(({ runId, description, review, error }) => [
    `## 布局审计 / ${runId}`,
    "",
    ...(description ? [`- 类型：${description.kind}｜布局：${description.layout ?? "—"}｜幕数：${description.scenes.length}`] : []),
    ...(review
      ? [
          `- 分数：${review.score} / 5`,
          `- 锚点：${review.anchor}`,
          `- 焦点：${review.focus}`,
          `- 参考层：${review.reference}`,
          `- 复读字幕：${review.narrationRepeat ? "是" : "否"}`,
          ...(review.detailsOnlyInSubtitles.length > 0 ? [`- 只在字幕里的信息：${review.detailsOnlyInSubtitles.join("；")}`] : []),
          ...(review.issues.length > 0 ? [`- 问题：${review.issues.join("；")}`] : []),
          ...(review.suggestions.length > 0 ? [`- 建议：${review.suggestions.join("；")}`] : []),
        ]
      : []),
    ...(error ? [`- 审计失败：${error}`] : []),
    "",
  ]),
].join("\n");

writeFileSync(join(outDir, "report.md"), `${markdown}\n`, "utf-8");
writeFileSync(
  join(outDir, "report.json"),
  `${JSON.stringify(
    {
      schemaVersion: "visual-review/1",
      runs: runIds,
      scored: score,
      results: results.map(({ shot, review, error }) => ({ ...shot, ...(review ? { review } : {}), ...(error ? { error } : {}) })),
      audits: audits.map(({ runId, description, review, error }) => ({ runId, ...(description ? { description } : {}), ...(review ? { review } : {}), ...(error ? { error } : {}) })),
    },
    null,
    2
  )}\n`,
  "utf-8"
);
console.log(`评审：${join(outDir, "report.md")}`);
