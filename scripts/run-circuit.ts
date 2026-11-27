/**
 * 电路工作流入口：OpenCode Go → knowledge/content-model → lesson-script → figure-plan
 * → staging（circuitDomainComposer）→ compile。
 *
 * 用法：pnpm circuit "画一个电池、电阻、灯泡串联的电路"
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RunRequest } from "@aniany/contracts";
import { RecordingChatModel } from "@aniany/models";
import { runPipeline } from "@aniany/pipeline";
import { CIRCUIT_QUESTION } from "@aniany/domains/profiles";
import { createRuntimeModels } from "./lib/llm";
import { buildWorkflow, profileFor } from "./lib/profiles";
import { finishRun, openRun } from "./lib/run-artifacts";
import { newRunId } from "./lib/run-id";

async function main(): Promise<void> {
  const question = process.argv.slice(2).join(" ").trim() || CIRCUIT_QUESTION;

  let models;
  try {
    models = createRuntimeModels();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    console.error("提示：设置 ANIANY_API_KEY，或先 `opencode /connect` 连接 OpenCode Go。");
    process.exit(1);
  }

  const chat = new RecordingChatModel(models.chat);
  const figure = models.figureModel ? new RecordingChatModel(models.figureModel) : undefined;
  const workflow = buildWorkflow(
    profileFor("circuit"),
    { chat, ...(figure ? { figureModel: figure } : {}) },
    { stagingMode: "scene-staging" }
  );

  const seed: RunRequest = { question, language: "zh" };
  const runId = newRunId();
  const opened = openRun(runId);
  console.log(`模型：${models.label}`);
  const result = await runPipeline(opened.runtime, workflow, { seed, runId });
  mkdirSync(opened.outDir, { recursive: true });
  writeFileSync(
    join(opened.outDir, "recordings.json"),
    JSON.stringify({ chat: chat.calls, figure: figure?.calls ?? [] }, null, 2),
    "utf-8"
  );
  await finishRun({
    runId,
    opened,
    result,
    writePlayable: true,
    identity: { source: "circuit", question, createdAt: new Date().toISOString(), domain: "circuit", model: models.label, stagingMode: "scene-staging" },
  });

  console.log(`运行完成：${result.manifest.status}  →  ai-runs/${runId}`);
  console.log(`调试：pnpm inspect ${runId}  或  pnpm debugger`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
