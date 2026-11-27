import { z } from "zod";

/**
 * 诊断信息（Diagnostic）。
 *
 * 所有跨阶段产物的 `diagnostics`、以及 compile 的 `issues`、coverage 的阻断项，
 * 统一用这一结构表达。描述「结果是否合格 / 存在什么不确定性」；
 * 阶段执行失败走 StageFailure。
 */
export const DiagnosticSeveritySchema = z.enum(["info", "warning", "error", "blocking"]);
export type DiagnosticSeverity = z.infer<typeof DiagnosticSeveritySchema>;

export const DiagnosticSchema = z.object({
  /** 诊断码，遵循错误码前缀约定（如 COVERAGE_*、COMPILE_*）。 */
  code: z.string(),
  severity: DiagnosticSeveritySchema,
  message: z.string(),
  /** 可选：指向出现问题的语义对象 / 节点 / beat。 */
  targetRef: z.string().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type Diagnostic = z.infer<typeof DiagnosticSchema>;
