import { AsyncLocalStorage } from "node:async_hooks";
import type { TokenUsage } from "./types";

interface UsageContext {
  meter: UsageMeter;
  stageId: string;
}

const storage = new AsyncLocalStorage<UsageContext>();

function add(a: TokenUsage, b: Partial<TokenUsage>): TokenUsage {
  return {
    inputTokens: a.inputTokens + (b.inputTokens ?? 0),
    outputTokens: a.outputTokens + (b.outputTokens ?? 0),
    reasoningTokens: a.reasoningTokens + (b.reasoningTokens ?? 0),
  };
}

function empty(): TokenUsage {
  return { inputTokens: 0, outputTokens: 0, reasoningTokens: 0 };
}

export class UsageMeter {
  private totalUsage = empty();
  private byStage = new Map<string, TokenUsage>();

  add(stageId: string, usage?: Partial<TokenUsage>): void {
    if (!usage) return;
    if (!usage.inputTokens && !usage.outputTokens && !usage.reasoningTokens) return;
    this.totalUsage = add(this.totalUsage, usage);
    this.byStage.set(stageId, add(this.byStage.get(stageId) ?? empty(), usage));
  }

  total(): TokenUsage | undefined {
    const { inputTokens, outputTokens, reasoningTokens } = this.totalUsage;
    return inputTokens || outputTokens || reasoningTokens ? { inputTokens, outputTokens, reasoningTokens } : undefined;
  }

  forStage(stageId: string): TokenUsage | undefined {
    const usage = this.byStage.get(stageId);
    if (!usage) return undefined;
    const { inputTokens, outputTokens, reasoningTokens } = usage;
    return inputTokens || outputTokens || reasoningTokens ? { inputTokens, outputTokens, reasoningTokens } : undefined;
  }
}

/** 把模型调用归属到当前阶段；没有活动 run 时忽略。 */
export function recordModelUsage(usage?: Partial<TokenUsage>): void {
  const context = storage.getStore();
  context?.meter.add(context.stageId, usage);
}

export function withUsage<T>(meter: UsageMeter, stageId: string, task: () => Promise<T>): Promise<T> {
  return storage.run({ meter, stageId }, task);
}
