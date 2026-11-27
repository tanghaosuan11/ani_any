import { adapterFor } from "./adapters";

export interface ValidationIssue {
  path: string;
  message: string;
}

export type ValidationResult = { ok: true } | { ok: false; issues: ValidationIssue[] };

/** 按 kind 的合同 schema 校验；未知 kind 只检查 JSON 形状（由调用方保证可序列化）。 */
export function validatePayload(kind: string, payload: unknown): ValidationResult {
  const adapter = adapterFor(kind);
  if (!adapter) return { ok: true };
  const result = adapter.schema.safeParse(payload);
  if (result.success) return { ok: true };
  return {
    ok: false,
    issues: result.error.issues.slice(0, 20).map((issue) => ({
      path: issue.path.map(String).join(".") || "(root)",
      message: issue.message,
    })),
  };
}
