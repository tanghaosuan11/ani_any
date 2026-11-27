/**
 * 真实模型端到端运行入口。
 *
 * 用法：
 *   pnpm generate "解方程 2x + 3 = 7" [--image ./q.png]   # 真实模型（读 .env）
 *   pnpm generate --offline "解方程 2x + 3 = 7"            # 离线（脚本化模型，调试各阶段）
 *   pnpm generate --practice=drag "为什么天空是蓝色的？"      # 显式开启作答表单：off / match / drag / text
 *   pnpm generate --objects "为什么天空是蓝色的？"             # 强制尝试通用物体场景
 *   pnpm generate --no-explanation-units "为什么天空是蓝色的？" # 关闭默认的解释单元实验
 *   pnpm generate --document article.md --mode=lesson        # 单篇文档生成单集
 *   pnpm generate "什么是 Rust 所有权" --mode=answer          # 只生成文本回答
 *   pnpm generate --document article.md --presentation=visual # 文档生成单集
 *   pnpm generate --staging=legacy "解方程 2x + 3 = 7"     # 回滚旧 Direction + Composition
 *
 * 每次运行的阶段产物都落盘到 ai-runs/<runId>/（manifest + artifacts + summary），
 * 供 `pnpm inspect <runId>` / `pnpm debugger` 浏览、溯源、对比、重跑。
 */
import { basename, join } from "node:path";
import type { AssetSource, Presentation, ResolvedAsset, RunMode, RunRequest } from "@aniany/contracts";
import {
  OpenAICompatibleModel,
  RecordingChatModel,
  RecordingVisionModel,
  type ChatModel,
  type VisionModel,
} from "@aniany/models";
import { createRuntimeModels } from "./lib/llm";
import { contentHash, runPipeline } from "@aniany/pipeline";
import { resolveMode, resolvePresentation, usesAnswerWorkflow, withAnswerStage } from "@aniany/workflow";
import { readFileSync, writeFileSync } from "node:fs";
import { generateAnswer } from "./lib/answer-run";
import { buildWorkflow, LESSON_KNOWLEDGE_CONCEPTS, resolveProfileWithDecision } from "./lib/profiles";
import { shouldGenerateExplanationUnits } from "./lib/explanation-units-scope";
import { parseOption, parsePracticeArgs } from "./lib/run-options";
import { runOffline } from "./lib/run-offline";
import { finishRun, openRun } from "./lib/run-artifacts";
import { newRunId } from "./lib/run-id";

function env(name: string): string | undefined {
  return process.env[name] || undefined;
}

function makeFileAssetSource(): AssetSource {
  return {
    async resolve(ref: string): Promise<ResolvedAsset> {
      const { readFileSync } = await import("node:fs");
      const data = readFileSync(ref);
      const png = data[0] === 0x89 && data[1] === 0x50;
      return {
        data: new Uint8Array(data),
        mime: png ? "image/png" : "image/jpeg",
        width: png ? data.readUInt32BE(16) : 0,
        height: png ? data.readUInt32BE(20) : 0,
        byteSize: data.length,
      };
    },
  };
}

async function main(): Promise<void> {
  const parsed = parsePracticeArgs(process.argv.slice(2));
  const practice = parsed.practice;
  const objects = parsed.objects;
  let rest = parsed.args;
  const noExplanationUnits = rest.includes("--no-explanation-units");
  const explanationUnits = !noExplanationUnits;
  rest = rest.filter((arg) => arg !== "--explanation-units" && arg !== "--no-explanation-units");
  const offline = rest.includes("--offline");
  rest = rest.filter((arg) => arg !== "--offline");
  const image = parseOption(rest, "--image");
  const documentOpt = parseOption(image.rest, "--document");
  const modeOpt = parseOption(documentOpt.rest, "--mode");
  const presentationOpt = parseOption(modeOpt.rest, "--presentation");
  const stagingOpt = parseOption(presentationOpt.rest, "--staging");
  const question = stagingOpt.rest.join(" ").trim();
  const imagePath = image.value;
  const documentPath = documentOpt.value;
  const mode = modeOpt.value as RunMode | undefined;
  const presentation = presentationOpt.value as Presentation | undefined;
  const stagingMode = stagingOpt.value === "legacy" ? ("legacy" as const) : ("scene-staging" as const);

  const documentText = documentPath ? readFileSync(documentPath, "utf-8") : undefined;
  const document = documentText
    ? {
        id: `doc-${contentHash(documentText).slice(0, 10)}`,
        title: basename(documentPath!),
        text: documentText,
        format: (documentPath!.endsWith(".md") || documentPath!.endsWith(".markdown") ? "markdown" : "text") as "text" | "markdown",
      }
    : undefined;
  const request = {
    ...(question ? { question } : {}),
    ...(document ? { document } : {}),
    ...(mode ? { mode } : {}),
    ...(presentation ? { presentation } : {}),
  };
  const effectiveMode = resolveMode(request);
  const effectivePresentation = resolvePresentation({ ...request, mode: effectiveMode });
  const textAnswer = usesAnswerWorkflow({ ...request, mode: effectiveMode, presentation: effectivePresentation });
  const mixed = effectivePresentation === "mixed";

  if (offline) {
    if (documentPath) throw new Error("--offline 暂不支持 --document；请使用真实模型入口");
    if (textAnswer) throw new Error("--offline 不支持文本回答；请使用真实模型入口");
    if (mixed) throw new Error("--offline 不支持 mixed；请使用真实模型入口");
    const r = await runOffline(question || "解方程 2x + 3 = 7", {
      ...(practice ? { practice } : {}),
      ...(objects !== undefined ? { objects } : {}),
      ...(stagingMode ? { stagingMode } : {}),
    });
    console.log(`运行完成：${r.status}  →  ai-runs/${r.runId}`);
    console.log(`调试：pnpm inspect ${r.runId}  或  pnpm debugger`);
    return;
  }

  if (textAnswer && (imagePath || practice || objects !== undefined)) {
    throw new Error("文本回答不支持 --image / --practice / --objects");
  }

  let models;
  try {
    models = createRuntimeModels();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    console.error("提示：设置 ANIANY_API_KEY，或先 `opencode /connect` 连接 OpenCode Go；也可用 --offline 离线调试。");
    process.exit(1);
  }

  const baseUrl = env("ANIANY_BASE_URL") ?? "https://api.openai.com/v1";
  const apiKey = env("ANIANY_API_KEY");
  const visionModel = env("ANIANY_VISION_MODEL");

  const recordingChat = new RecordingChatModel(models.chat);
  const chat: ChatModel = recordingChat;
  let vision: VisionModel | undefined;
  const recordings: { chat?: unknown; vision?: unknown } = { chat: recordingChat.calls };
  if (visionModel && apiKey) {
    const recordingVision = new RecordingVisionModel(new OpenAICompatibleModel({ baseUrl, apiKey, model: visionModel, promptVersion: "1" }));
    vision = recordingVision;
    recordings.vision = recordingVision.calls;
  }

  if (textAnswer) {
    const generated = await generateAnswer(
      { ...(question ? { question } : {}), ...(document ? { document } : {}) },
      { models: { chat, label: models.label } }
    );
    console.log(JSON.stringify(generated.answer, null, 2));
    console.log(`\n已保存：ai-runs/${generated.runId}`);
    return;
  }

  const questionText = question || document?.title || "解方程 2x + 3 = 7";
  const { profile, decision } = await resolveProfileWithDecision({ chat }, questionText);
  const unitsEnabled = explanationUnits && shouldGenerateExplanationUnits(profile, questionText);
  const authoringWorkflow = buildWorkflow(
    profile,
    { chat, ...(models.figureModel ? { figureModel: models.figureModel } : {}) },
    {
      ...(vision ? { vision } : {}),
      ...(imagePath ? { assetSource: makeFileAssetSource() } : {}),
      ...(practice ? { practice } : {}),
      ...(objects !== undefined ? { objects } : {}),
      knowledgeConcepts: LESSON_KNOWLEDGE_CONCEPTS,
      hedgeUnverified: true,
      scenarioSkipComputed: true,
      ...(unitsEnabled ? { explanationUnits: true } : {}),
      ...(stagingMode ? { stagingMode } : {}),
    }
  );
  const workflow = mixed ? withAnswerStage(authoringWorkflow) : authoringWorkflow;

  console.log(`模型：${models.label} · 领域：${profile.id}（${decision.source}）`);
  const seed: RunRequest = {
    ...(question ? { question } : {}),
    ...(document ? { document } : {}),
    mode: effectiveMode,
    presentation: effectivePresentation,
    language: "zh",
    assets: imagePath ? [{ id: "img-1", ref: imagePath, mime: "image/png" }] : [],
  };

  const runId = newRunId();
  const opened = openRun(runId);
  const result = await runPipeline(opened.runtime, workflow, { seed, runId });
  writeFileSync(join(opened.outDir, "recordings.json"), JSON.stringify(recordings, null, 2), "utf-8");
  await finishRun({
    runId,
    opened,
    result,
    writePlayable: true,
    identity: {
      source: "live",
      question: questionText,
      createdAt: new Date().toISOString(),
      domain: profile.id,
      label: profile.label,
      model: models.label,
      routing: decision,
      ...(practice ? { practice } : {}),
      ...(objects !== undefined ? { objects } : {}),
      knowledgeConcepts: LESSON_KNOWLEDGE_CONCEPTS,
      hedgeUnverified: true,
      ...(unitsEnabled ? { explanationUnits: true } : {}),
      ...(stagingMode ? { stagingMode } : {}),
    },
  });

  console.log(`运行完成：${result.manifest.status}  →  ai-runs/${runId}`);
  console.log(`调试：pnpm inspect ${runId}  或  pnpm debugger`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
