import { describe, expect, it } from "vitest";
import type { ChatModel, VisionModel } from "@aniany/models";
import type { PipelineRunManifest } from "@aniany/pipeline";
import { UsageMeter, withUsage } from "@aniany/pipeline";
import { GenerationTimer } from "../scripts/lib/generation-timing";

/** 可控时钟：模型调用耗时 = 每次调用前设定的 cost。 */
function setup() {
  let t = 0;
  const timer = new GenerationTimer(() => t);
  let cost = 0;
  let fail = false;
  const inner: ChatModel = {
    id: "m",
    model: "m",
    promptVersion: "1",
    async generate() {
      t += cost;
      if (fail) throw new Error("boom");
      return { text: "{}", model: "m", usage: { inputTokens: 10, outputTokens: 100, reasoningTokens: 80 } };
    },
  };
  return {
    timer,
    model: timer.wrap(inner),
    at: (ms: number) => (t = ms),
    call: async (model: ChatModel, ms: number, failing = false) => {
      cost = ms;
      fail = failing;
      await model.generate({ user: "q" }).catch(() => undefined);
    },
  };
}

const iso = (ms: number) => new Date(ms).toISOString();

function manifest(stages: Array<[string, string, number, number]>): PipelineRunManifest {
  return {
    runId: "r",
    workflowId: "wf",
    workflowVersion: "1",
    status: "completed",
    seedHash: "s",
    createdAt: iso(0),
    updatedAt: iso(0),
    outputs: {},
    stageRuns: stages.map(([stageId, status, start, end]) => ({
      stageId,
      stageRunId: stageId,
      status: status as "succeeded",
      contractVersion: "1",
      inputRefs: [],
      attempts: 1,
      repairs: 0,
      startedAt: iso(start),
      completedAt: iso(end),
    })),
  } as PipelineRunManifest;
}

describe("生成耗时统计", () => {
  it("模型用量进入当前阶段", async () => {
    const { model } = setup();
    const meter = new UsageMeter();
    await withUsage(meter, "knowledge", () => model.generate({ user: "q" }));
    expect(meter.forStage("knowledge")).toEqual({ inputTokens: 10, outputTokens: 100, reasoningTokens: 80 });
    expect(meter.total()).toEqual({ inputTokens: 10, outputTokens: 100, reasoningTokens: 80 });
  });

  it("识图用量进入当前阶段", async () => {
    const timer = new GenerationTimer(() => 0);
    const vision: VisionModel = {
      id: "v",
      model: "v",
      promptVersion: "1",
      async read() {
        return { text: "{}", model: "v", usage: { inputTokens: 7, outputTokens: 3 } };
      },
    };
    const meter = new UsageMeter();
    await withUsage(meter, "source", () => timer.wrapVision(vision).read({ image: { url: "x" }, prompt: "p" }));
    expect(meter.forStage("source")).toEqual({ inputTokens: 7, outputTokens: 3, reasoningTokens: 0 });
  });

  it("调用按开始时刻归到阶段", async () => {
    const { timer, model, at, call } = setup();
    at(1000);
    await call(model, 2000); // 路由：1000~3000
    at(3000);
    await call(model, 90000); // knowledge：3000~93000
    const timing = timer.summarize({
      start: 0,
      end: 95000,
      routing: { start: 1000, end: 3000 },
      pipeline: { start: 3000, end: 94000 },
      manifest: manifest([
        ["source", "succeeded", 3000, 3000],
        ["knowledge", "succeeded", 3000, 93000],
        ["compile", "succeeded", 93000, 94000],
      ]),
    });
    expect(timing.totalMs).toBe(95000);
    expect(timing.routingMs).toBe(2000);
    expect(timing.pipelineMs).toBe(91000);
    expect(timing.stages).toEqual([
      { stageId: "source", status: "succeeded", ms: 0 },
      { stageId: "knowledge", status: "succeeded", ms: 90000 },
      { stageId: "compile", status: "succeeded", ms: 1000 },
    ]);
    expect(timing.modelCalls.map((c) => [c.stage, c.ms, c.reasoningTokens])).toEqual([
      ["routing", 2000, 80],
      // source 在 3000 同一毫秒结束，不应抢走从 3000 开始的 knowledge 调用。
      ["knowledge", 90000, 80],
    ]);
    expect(timing.tokens).toEqual({ input: 20, output: 200, reasoning: 160 });
  });

  it("失败调用也记录，缺清单记 other", async () => {
    const { timer, model, at, call } = setup();
    at(500);
    await call(model, 100, true);
    const timing = timer.summarize({ start: 0, end: 700 });
    expect(timing.modelCalls).toEqual([{ stage: "other", ms: 100, ok: false, error: "boom" }]);
    expect(timing.stages).toEqual([]);
    expect(timing.tokens).toEqual({ input: 0, output: 0, reasoning: 0 });
  });
});
