import type { Diagnostic } from "@aniany/contracts";
import type { ManifestView, RunMetaView, Timing } from "@aniany/debug-contracts";

export type FindingSeverity = "error" | "warn" | "info";

export interface DiagnosisFinding {
  code: string;
  severity: FindingSeverity;
  title: string;
  detail?: string;
  stageId?: string;
}

export interface RunDiagnosis {
  status: string;
  summary: string;
  findings: DiagnosisFinding[];
}

export interface DiagnosisInput {
  manifest: ManifestView;
  meta?: RunMetaView;
  timing?: Timing;
  /** compile 产物里的诊断（issues）。 */
  compileIssues?: readonly Diagnostic[];
  /** 本 run 的编辑记录数与涉及阶段。 */
  edits?: { count: number; stages: readonly string[] };
  /** 现算产物与磁盘不一致的阶段。 */
  changedVsDisk?: readonly string[];
}

const RANK: Record<FindingSeverity, number> = { error: 0, warn: 1, info: 2 };

function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

function issueText(issue: Diagnostic): string {
  const target = issue.targetRef ? ` @${issue.targetRef}` : "";
  return `${issue.severity} ${issue.code}${target}: ${issue.message}`;
}

function isError(issue: Diagnostic): boolean {
  return issue.severity === "error" || issue.severity === "blocking";
}

/** 把一条运行里散落的异常收成一份按严重度排序的诊断。 */
export function diagnoseRun(input: DiagnosisInput): RunDiagnosis {
  const { manifest, meta, timing } = input;
  const findings: DiagnosisFinding[] = [];
  const failed = manifest.stageRuns.filter((stage) => stage.status === "failed");

  for (const stage of failed) {
    const parts = [stage.failure?.code, stage.failure?.message].filter((part): part is string => Boolean(part));
    findings.push({
      code: "failed-stage",
      severity: "error",
      title: `阶段 ${stage.stageId} 失败`,
      ...(parts.length > 0 ? { detail: parts.join("：") } : {}),
      stageId: stage.stageId,
    });
  }

  if (failed.length === 0 && meta?.error) {
    findings.push({ code: "run-error", severity: "error", title: "运行报错", detail: meta.error });
  }
  if (failed.length === 0 && manifest.status !== "completed") {
    findings.push({
      code: "run-status",
      severity: "warn",
      title: `运行状态是 ${manifest.status}，但没有失败阶段`,
      ...(meta?.error ? { detail: meta.error } : {}),
    });
  }

  const skipped = new Map<string, string[]>();
  for (const stage of manifest.stageRuns) {
    if (stage.status === "skipped") {
      const reason = stage.skipReason ?? "unknown";
      skipped.set(reason, [...(skipped.get(reason) ?? []), stage.stageId]);
    } else if (stage.status !== "failed" && (stage.attempts > 1 || stage.repairs > 0)) {
      findings.push({
        code: "retry",
        severity: "warn",
        title: `阶段 ${stage.stageId} 重试 ${stage.attempts} 次、修复 ${stage.repairs} 次`,
        stageId: stage.stageId,
      });
    }
  }
  for (const [reason, ids] of skipped) {
    findings.push({
      code: "skipped-stage",
      severity: "info",
      title: `${ids.length} 个阶段被跳过（${reason}）`,
      detail: ids.join(" / "),
      ...(ids.length === 1 ? { stageId: ids[0] } : {}),
    });
  }

  const issues = input.compileIssues ?? [];
  const issueErrors = issues.filter(isError);
  if (issues.length > 0) {
    findings.push({
      code: "compile-issues",
      severity: issueErrors.length > 0 ? "error" : "warn",
      title: `compile 诊断 ${issues.length} 条${issueErrors.length > 0 ? `（${issueErrors.length} 个错误）` : ""}`,
      detail: issues.slice(0, 3).map(issueText).join("；"),
      stageId: "compile",
    });
  }
  if (!manifest.outputs.compile && !failed.some((stage) => stage.stageId === "compile")) {
    findings.push({ code: "no-compile", severity: "error", title: "没有 compile 产物", stageId: "compile" });
  }

  if (input.changedVsDisk && input.changedVsDisk.length > 0) {
    findings.push({
      code: "disk-mismatch",
      severity: "warn",
      title: `${input.changedVsDisk.length} 个阶段的现算产物与磁盘不一致`,
      detail: input.changedVsDisk.join(" / "),
    });
  }

  if (input.edits && input.edits.count > 0) {
    findings.push({
      code: "edits",
      severity: "info",
      title: `本 run 有 ${input.edits.count} 次编辑`,
      detail: [...new Set(input.edits.stages)].join(" / "),
    });
  }

  const slow = [...(timing?.stages ?? [])].filter((stage) => stage.ms > 0).sort((a, b) => b.ms - a.ms);
  const slowest = slow[0];
  if (slowest) {
    findings.push({
      code: "slow-stage",
      severity: "info",
      title: `最慢阶段 ${slowest.stageId}（${formatMs(slowest.ms)}）`,
      ...(slow.length > 1
        ? { detail: slow.slice(1, 3).map((stage) => `${stage.stageId} ${formatMs(stage.ms)}`).join("，") }
        : {}),
      stageId: slowest.stageId,
    });
  }

  const errors = findings.filter((finding) => finding.severity === "error").length;
  const warns = findings.filter((finding) => finding.severity === "warn").length;
  const summary =
    errors > 0
      ? `发现 ${errors} 个错误${warns > 0 ? `、${warns} 个警告` : ""}`
      : warns > 0
        ? `没有错误，${warns} 个警告`
        : `没有明显问题：${manifest.stageRuns.length} 个阶段`;

  findings.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  return { status: manifest.status, summary, findings };
}
