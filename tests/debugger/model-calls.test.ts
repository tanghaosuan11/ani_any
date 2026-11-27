import { describe, expect, it } from "vitest";
import { mergeModelCalls, tokensOf } from "@aniany/debug-core";
import type { RecordedChatCall, RecordedVisionCall, Recordings, Timing } from "@aniany/debug-contracts";

function chat(user: string, text: string): RecordedChatCall {
  return {
    request: { user },
    result: { text, model: "model-x", usage: { inputTokens: 10, outputTokens: 5, reasoningTokens: 2 } },
  };
}

function timing(calls: Timing["modelCalls"]): Timing {
  return { totalMs: 1000, stages: [], modelCalls: calls };
}

describe("模型调用合并（recordings + timing）", () => {
  it("没有 sidecar 时返回空", () => {
    expect(mergeModelCalls(undefined, undefined)).toEqual([]);
  });

  it("调用按顺序对到 prompt 上", () => {
    const recordings: Recordings = { chat: [chat("u1", "r1"), chat("u2", "r2")] };
    const calls = mergeModelCalls(
      recordings,
      timing([
        { stage: "knowledge", ms: 100, ok: true, inputTokens: 1, outputTokens: 2 },
        { stage: "scenario", ms: 200, ok: true },
      ])
    );

    expect(calls.map((call) => call.stage)).toEqual(["knowledge", "scenario"]);
    expect(calls[0]?.ms).toBe(100);
    expect(calls[1]?.ms).toBe(200);
    expect(calls[0]?.result.text).toBe("r1");
  });

  it("多出的调用标 unknown", () => {
    const calls = mergeModelCalls(
      { chat: [chat("u1", "r1"), chat("u2", "r2")] },
      timing([{ stage: "knowledge", ms: 10, ok: true }])
    );
    expect(calls).toHaveLength(2);
    expect(calls[1]?.stage).toBe("unknown");
  });

  it("timing 多出来的调用标未录制，不丢", () => {
    const calls = mergeModelCalls(
      { chat: [chat("u1", "r1")] },
      timing([
        { stage: "knowledge", ms: 10, ok: true },
        { stage: "scenario", ms: 20, ok: false, inputTokens: 7 },
      ])
    );
    expect(calls).toHaveLength(2);
    expect(calls[1]?.stage).toBe("scenario");
    const request = calls[1]?.request;
    expect(request && "user" in request ? request.user : undefined).toBe("(未录制)");
    expect(calls[1]?.usage?.inputTokens).toBe(7);
  });

  it("vision 调用归到 source，保持可见", () => {
    const vision: RecordedVisionCall = { request: { prompt: "看图" }, result: { text: "图", model: "v" } };
    const calls = mergeModelCalls({ chat: [], vision: [vision] }, timing([]));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.stage).toBe("source");
    expect(calls[0]?.source).toBe("vision");
  });

  it("token 合计按调用求和", () => {
    const calls = mergeModelCalls({ chat: [chat("u1", "r1"), chat("u2", "r2")] }, timing([]));
    expect(tokensOf(calls)).toEqual({ input: 20, output: 10, reasoning: 4 });
  });
});
