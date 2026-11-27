import type { Schema, StageFailure } from "@aniany/contracts";
import { ModelContractError, type ChatModel } from "@aniany/models";

export function repairSuffix(failure: Pick<StageFailure, "message">): string {
  return `\n\n上一次输出不合格：${failure.message}\n请只输出符合 schema 的 JSON，并修正上面的问题。`;
}

export async function generateDraft<D>(args: {
  model: ChatModel;
  system: string;
  user: string;
  schema: Schema<D>;
  signal?: AbortSignal;
  temperature?: number;
  timeoutMs?: number;
}): Promise<D> {
  const result = await args.model.generate({
    system: args.system,
    user: args.user,
    schema: args.schema,
    ...(args.temperature !== undefined ? { temperature: args.temperature } : {}),
    ...(args.signal ? { signal: args.signal } : {}),
    ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
  });
  if (result.parsed === undefined) throw new ModelContractError("模型没有返回结构化结果");
  return result.parsed as D;
}
