/** 生成耗时统计（服务端 scripts/lib/generation-timing 写入 meta.json 的结构）及其展示文字。 */
export interface GenerationTiming {
  totalMs: number;
  /** 先播后补时：发起 → 首个可播版本。 */
  firstPlayableMs?: number;
  routingMs?: number;
  stages: Array<{ stageId: string; status: string; ms: number }>;
  modelCalls: Array<{ stage: string; ms: number; reasoningTokens?: number; outputTokens?: number }>;
  tokens: { input: number; output: number; reasoning: number };
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** 一行摘要：总耗时（先播后补时含首播耗时）+ 最慢的阶段。 */
export function timingSummary(timing: GenerationTiming): string {
  const slowest = [...timing.stages].sort((a, b) => b.ms - a.ms)[0];
  const first = timing.firstPlayableMs !== undefined && timing.totalMs - timing.firstPlayableMs > 1000 ? `首播 ${seconds(timing.firstPlayableMs)} · ` : "";
  return `${first}生成 ${seconds(timing.totalMs)}${slowest && slowest.ms > 0 ? `（${slowest.stageId} ${seconds(slowest.ms)}）` : ""}`;
}

/** 悬停明细：路由、各阶段、模型调用与 token。 */
export function timingDetail(timing: GenerationTiming): string {
  const lines = [`总耗时 ${seconds(timing.totalMs)}`];
  if (timing.firstPlayableMs !== undefined) lines.push(`  首个可播版本 ${seconds(timing.firstPlayableMs)}`);
  if (timing.routingMs !== undefined) lines.push(`  路由 ${seconds(timing.routingMs)}`);
  for (const stage of timing.stages) if (stage.status !== "skipped") lines.push(`  ${stage.stageId} ${seconds(stage.ms)}`);
  for (const call of timing.modelCalls) lines.push(`模型调用 · ${call.stage} ${seconds(call.ms)}  输出 ${call.outputTokens ?? "?"}（推理 ${call.reasoningTokens ?? "?"}）`);
  lines.push(`token：输入 ${timing.tokens.input} · 输出 ${timing.tokens.output}（推理 ${timing.tokens.reasoning}）`);
  return lines.join("\n");
}
