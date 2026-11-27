import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ChatModel, ChatRequest, ChatResult, VisionModel, VisionRequest, VisionResult } from "@aniany/models";
import { recordModelUsage, type PipelineRunManifest } from "@aniany/pipeline";

/**
 * 生成耗时统计（scripts 层，只做审计，不进任何产物）。
 *
 * - 包装模型：记录每次调用的开始时刻、耗时与 token 用量（含推理）；
 * - 归属阶段：调用开始时刻落在哪个阶段的区间里就算哪个阶段（区间来自运行清单），落在路由区间算 routing；
 * - 汇总：发起 → 编译完成的总耗时、路由 / 流水线耗时、各阶段耗时、token 合计。
 */

export interface ModelCallTiming {
  /** 归属的阶段（routing = 领域路由；other = 不在任何已知区间）。 */
  stage: string;
  ms: number;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  ok: boolean;
  /** 失败原因（只用于本地审计，不进模型产物）。 */
  error?: string;
}

export interface StageTiming {
  stageId: string;
  status: string;
  ms: number;
}

export interface GenerationTiming {
  /** 发起 → 编译完成（失败时到失败为止）。 */
  totalMs: number;
  /** 先播后补时：发起 → 首个可播版本交付。 */
  firstPlayableMs?: number;
  routingMs?: number;
  pipelineMs?: number;
  stages: StageTiming[];
  modelCalls: ModelCallTiming[];
  tokens: { input: number; output: number; reasoning: number };
}

export interface Span {
  start: number;
  end: number;
}

interface RecordedCall extends Omit<ModelCallTiming, "stage"> {
  startedAt: number;
}

export class GenerationTimer {
  private readonly calls: RecordedCall[] = [];

  constructor(private readonly clock: () => number = () => Date.now()) {}

  now(): number {
    return this.clock();
  }

  /** 包装模型：调用照常转发，同时记录耗时与用量。 */
  wrap(model: ChatModel): ChatModel {
    const calls = this.calls;
    const clock = this.clock;
    return {
      id: model.id,
      model: model.model,
      promptVersion: model.promptVersion,
      async generate(request: ChatRequest): Promise<ChatResult> {
        const startedAt = clock();
        try {
          const result = await model.generate(request);
          recordModelUsage(result.usage);
          calls.push({ startedAt, ms: clock() - startedAt, ok: true, ...result.usage });
          return result;
        } catch (err) {
          calls.push({ startedAt, ms: clock() - startedAt, ok: false, error: err instanceof Error ? err.message : String(err) });
          throw err;
        }
      },
    };
  }

  /** 包装识图模型：同样记录用量与耗时。 */
  wrapVision(model: VisionModel): VisionModel {
    const calls = this.calls;
    const clock = this.clock;
    return {
      id: model.id,
      model: model.model,
      promptVersion: model.promptVersion,
      async read(request: VisionRequest): Promise<VisionResult> {
        const startedAt = clock();
        try {
          const result = await model.read(request);
          recordModelUsage(result.usage);
          calls.push({ startedAt, ms: clock() - startedAt, ok: true, ...result.usage });
          return result;
        } catch (err) {
          calls.push({ startedAt, ms: clock() - startedAt, ok: false, error: err instanceof Error ? err.message : String(err) });
          throw err;
        }
      },
    };
  }

  summarize(opts: { start: number; end: number; firstPlayableAt?: number; routing?: Span; pipeline?: Span; manifest?: PipelineRunManifest }): GenerationTiming {
    const stageSpans = (opts.manifest?.stageRuns ?? []).map((run) => {
      const start = Date.parse(run.startedAt);
      const end = run.completedAt ? Date.parse(run.completedAt) : start;
      return { stageId: run.stageId, status: run.status, start, end };
    });
    const within = (t: number, span: Span) => t >= span.start && t <= span.end;
    const candidates = [
      ...(opts.routing ? [{ stageId: "routing", ...opts.routing }] : []),
      ...stageSpans.filter((span) => span.status !== "skipped"),
    ];
    // 一次调用不会跨区间：优先取整段调用都落在其中的区间（避免在同一毫秒结束的区间抢走归属），再退回按开始时刻。
    const stageOf = (call: RecordedCall): string => {
      const end = call.startedAt + call.ms;
      const containing = candidates.find((span) => within(call.startedAt, span) && within(end, span));
      return (containing ?? candidates.find((span) => within(call.startedAt, span)))?.stageId ?? "other";
    };
    const modelCalls = this.calls.map((call) => {
      const { startedAt: _startedAt, ...rest } = call;
      return { stage: stageOf(call), ...rest };
    });
    const sum = (pick: (call: ModelCallTiming) => number | undefined) => modelCalls.reduce((total, call) => total + (pick(call) ?? 0), 0);
    return {
      totalMs: opts.end - opts.start,
      ...(opts.firstPlayableAt !== undefined ? { firstPlayableMs: opts.firstPlayableAt - opts.start } : {}),
      ...(opts.routing ? { routingMs: opts.routing.end - opts.routing.start } : {}),
      ...(opts.pipeline ? { pipelineMs: opts.pipeline.end - opts.pipeline.start } : {}),
      stages: stageSpans.map(({ stageId, status, start, end }) => ({ stageId, status, ms: end - start })),
      modelCalls,
      tokens: { input: sum((c) => c.inputTokens), output: sum((c) => c.outputTokens), reasoning: sum((c) => c.reasoningTokens) },
    };
  }
}

/** 写 run 目录下的 timing.json（人可直接读的完整统计）。 */
export function writeTimingFile(dir: string, timing: GenerationTiming): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "timing.json"), JSON.stringify(timing, null, 2), "utf-8");
}
