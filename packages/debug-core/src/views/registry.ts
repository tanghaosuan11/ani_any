import type { ArtifactEnvelope, Diagnostic } from "@aniany/contracts";
import type { StageDetail, SummaryRow, ViewBlock } from "@aniany/debug-contracts";
import { adapterFor } from "../adapters";
import { fallbackRows, isRecord } from "../adapters/helpers";

export interface StageViewModel {
  summary: SummaryRow[];
  diagnostics: Diagnostic[];
  blocks: ViewBlock[];
  raw: unknown;
}

function isDiagnostic(value: unknown): value is Diagnostic {
  return (
    isRecord(value) &&
    typeof value.code === "string" &&
    typeof value.message === "string" &&
    (value.severity === "info" || value.severity === "warning" || value.severity === "error" || value.severity === "blocking")
  );
}

function diagnosticsOf(envelope: ArtifactEnvelope<unknown> | undefined, payload: unknown): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  if (envelope?.diagnostics) diagnostics.push(...envelope.diagnostics);
  const fromPayload = isRecord(payload) ? payload.diagnostics : undefined;
  if (Array.isArray(fromPayload)) diagnostics.push(...fromPayload.filter(isDiagnostic));
  const issues = isRecord(payload) ? payload.issues : undefined;
  if (Array.isArray(issues)) diagnostics.push(...issues.filter(isDiagnostic));
  return diagnostics;
}

/**
 * 阶段视图：通用摘要 + 诊断 + 阶段专用 blocks + 原始 JSON。
 *
 * 专用视图由 adapter 注册表提供；schema 不匹配时保留摘要、清空 blocks、加一条降级警告。
 */
export function renderStageView(stage: StageDetail): StageViewModel {
  const envelope = stage.envelope;
  const payload = envelope?.payload;
  const adapter = adapterFor(envelope?.kind);
  const diagnostics = diagnosticsOf(envelope, payload);
  let summary: SummaryRow[] = [];
  let blocks: ViewBlock[] = [];

  if (adapter) {
    const result = adapter.schema.safeParse(payload);
    if (result.success) {
      summary = adapter.summary(result.data);
      blocks = adapter.blocks(result.data);
    } else {
      // 摘要函数对缺失字段容错，schema 失败时仍然给出可读的部分字段。
      summary = adapter.summary(payload as never);
      blocks = adapter.tolerant ? adapter.blocks(payload as never) : [];
      diagnostics.push({
        code: "DEBUG_VIEW_FALLBACK",
        severity: "warning",
        message: `${envelope?.kind} 的 payload 与当前 schema 不匹配，已退回原始 JSON`,
      });
    }
  } else {
    summary = fallbackRows(payload);
  }

  return { summary, diagnostics, blocks, raw: payload ?? null };
}
