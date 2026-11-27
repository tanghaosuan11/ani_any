import type { Diagnostic } from "@aniany/contracts";
import { diagnoseRun, type RunDiagnosis } from "@aniany/debug-core";
import type { DebugSource } from "./source";
import { runEditHistory } from "./edit-payload";

/** 诊断只需要 source 的打开/读阶段能力，测试可以给假实现。 */
export interface DiagnosisSource {
  kind: "run" | "fixture";
  debug: Pick<DebugSource, "open" | "stage">;
}

/** 组合 source + 编辑历史，交给 debug-core 的纯函数出结论。 */
export async function runDiagnosis(source: DiagnosisSource, runId: string): Promise<RunDiagnosis> {
  const detail = await source.debug.open(runId);
  let compileIssues: Diagnostic[] | undefined;
  try {
    const compile = await source.debug.stage(runId, "compile");
    const issues = (compile.envelope?.payload as { issues?: unknown } | undefined)?.issues;
    if (Array.isArray(issues)) compileIssues = issues as Diagnostic[];
  } catch {
    // compile 阶段失败时没有 issues，诊断里由 failed-stage / no-compile 覆盖。
  }
  const edits = source.kind === "run" ? runEditHistory(runId) : [];
  return diagnoseRun({
    manifest: detail.manifest,
    ...(detail.meta ? { meta: detail.meta } : {}),
    ...(detail.timing ? { timing: detail.timing } : {}),
    ...(compileIssues ? { compileIssues } : {}),
    edits: { count: edits.length, stages: edits.map((entry) => entry.stageId) },
  });
}
