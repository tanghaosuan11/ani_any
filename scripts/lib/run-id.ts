import { randomUUID } from "node:crypto";

/** 统一 runId 生成；前缀固定为 run-，来源由 meta.source 记录。 */
export function newRunId(): string {
  return `run-${randomUUID()}`;
}
