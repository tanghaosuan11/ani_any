/**
 * 文本回答的共用装配：命令行与播放器 API 都走这里。
 * 只做输入校验 → answer workflow → 落盘，不经过 direction / composition / compile。
 */
import { contentHash, runPipeline } from "@aniany/pipeline";
import type { PipelineRunManifest } from "@aniany/pipeline";
import type { AnswerDocument, RunRequest } from "@aniany/contracts";
import { createAnswerWorkflow } from "@aniany/workflow";
import { createRuntimeModels, type RuntimeModels } from "./llm";
import { finishRun, openRun, readAnswer, stageSummaries } from "./run-artifacts";
import { newRunId } from "./run-id";
import { recordRun } from "./run-history";

export interface AnswerDocumentInput {
  id?: string;
  title?: string;
  text: string;
  format: "text" | "markdown";
}

export interface AnswerRunRequest {
  question?: string;
  document?: AnswerDocumentInput;
}

export interface AnswerRunDependencies {
  models?: RuntimeModels;
  baseDir?: string;
}

export interface GeneratedAnswer {
  runId: string;
  answer: AnswerDocument;
  model: string;
  /** 写入历史的标题（问题或文档名）。 */
  question: string;
}

export async function generateAnswer(request: AnswerRunRequest, deps: AnswerRunDependencies = {}): Promise<GeneratedAnswer> {
  const question = request.question?.trim() ?? "";
  if (question.length > 1000) throw new Error("问题最多 1000 字");
  const source = request.document;
  const text = source?.text?.trim() ?? "";
  if (!question && !text) throw new Error("需要提供问题或文档");
  if (source && !text) throw new Error("文档内容不能为空");

  const models = deps.models ?? createRuntimeModels();
  const workflow = createAnswerWorkflow({ chat: models.chat, ...(models.choiceChat ? { choiceChat: models.choiceChat } : {}) });
  const document = source
    ? {
        id: source.id ?? `doc-${contentHash(source.text).slice(0, 10)}`,
        ...(source.title ? { title: source.title } : {}),
        text: source.text,
        format: source.format,
      }
    : undefined;
  const seed: RunRequest = {
    ...(question ? { question } : {}),
    ...(document ? { document } : {}),
    language: "zh",
    mode: document ? "summarize" : "answer",
  };
  const title = question || document?.title || "文档总结";
  const runId = newRunId();
  const opened = openRun(runId, { ...(deps.baseDir ? { baseDir: deps.baseDir } : {}) });
  const createdAt = new Date().toISOString();
  let manifest: PipelineRunManifest | undefined;
  try {
    const result = await runPipeline(opened.runtime, workflow, { seed, runId });
    manifest = result.manifest;
    const answer = await readAnswer(opened.runtime.store, result);
    if (!answer) {
      const failed = result.manifest.stageRuns.find((run) => run.status === "failed");
      throw new Error(`回答失败：${failed?.failure?.message ?? "没有 answer 产物"}`);
    }
    await finishRun({
      runId,
      opened,
      result,
      writePlayable: false,
      identity: {
        source: "answer",
        question: title,
        createdAt,
        model: models.label,
      },
    });
    return { runId, answer, model: models.label, question: title };
  } catch (err) {
    recordRun(
      {
        runId,
        source: "answer",
        question: title,
        createdAt,
        status: "failed",
        kind: "answer",
        model: models.label,
        error: err instanceof Error ? err.message : String(err),
        ...(manifest ? { stages: stageSummaries(manifest) } : {}),
      },
      deps.baseDir
    );
    throw err;
  }
}
