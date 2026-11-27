import type { RecordedChatCall, RecordedVisionCall, Recordings, Timing } from "@aniany/debug-contracts";

/** 一次模型调用在调试器里的一行。 */
export interface ModelCallView {
  index: number;
  source: "chat" | "vision";
  stage: string;
  ms?: number;
  ok?: boolean;
  usage?: { inputTokens?: number; outputTokens?: number; reasoningTokens?: number };
  request: RecordedChatCall["request"] | RecordedVisionCall["request"];
  result: RecordedChatCall["result"] | RecordedVisionCall["result"];
}

/**
 * 合并两份 sidecar：
 * - `recordings.json` 有 prompt/response，但没有阶段归属；
 * - `timing.json` 有阶段归属，但没有 prompt/response。
 *
 * 两者按调用顺序对齐。长度不一致时保留能对上的部分，剩下的标 `unknown` / `未录制`，不丢调用。
 */
export function mergeModelCalls(recordings: Recordings | undefined, timing: Timing | undefined): ModelCallView[] {
  const timingCalls = timing?.modelCalls ?? [];
  const chat = recordings?.chat ?? [];
  const vision = recordings?.vision ?? [];
  const out: ModelCallView[] = [];

  chat.forEach((call, index) => {
    const timed = timingCalls[index];
    out.push({
      index,
      source: "chat",
      stage: timed?.stage ?? "unknown",
      ...(timed ? { ms: timed.ms, ok: timed.ok } : {}),
      ...(call.result.usage ? { usage: call.result.usage } : {}),
      request: call.request,
      result: call.result,
    });
  });

  vision.forEach((call, index) => {
    out.push({
      index: chat.length + index,
      source: "vision",
      stage: "source",
      ...(call.result.usage ? { usage: call.result.usage } : {}),
      request: call.request,
      result: call.result,
    });
  });

  for (let index = chat.length; index < timingCalls.length; index++) {
    const timed = timingCalls[index];
    if (!timed) continue;
    out.push({
      index,
      source: "chat",
      stage: timed.stage,
      ms: timed.ms,
      ok: timed.ok,
      ...(timed.inputTokens !== undefined || timed.outputTokens !== undefined || timed.reasoningTokens !== undefined
        ? {
            usage: {
              ...(timed.inputTokens !== undefined ? { inputTokens: timed.inputTokens } : {}),
              ...(timed.outputTokens !== undefined ? { outputTokens: timed.outputTokens } : {}),
              ...(timed.reasoningTokens !== undefined ? { reasoningTokens: timed.reasoningTokens } : {}),
            },
          }
        : {}),
      request: { user: "(未录制)" },
      result: { text: "(未录制)", model: "?" },
    });
  }

  return out;
}

export function tokensOf(calls: readonly ModelCallView[]): { input: number; output: number; reasoning: number } {
  let input = 0;
  let output = 0;
  let reasoning = 0;
  for (const call of calls) {
    input += call.usage?.inputTokens ?? 0;
    output += call.usage?.outputTokens ?? 0;
    reasoning += call.usage?.reasoningTokens ?? 0;
  }
  return { input, output, reasoning };
}
