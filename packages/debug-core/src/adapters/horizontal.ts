import { CoverageReportSchema, VerificationReportSchema, type CoverageReport, type VerificationReport } from "@aniany/contracts";
import type { ArtifactKindAdapter, SummaryRow, ViewBlock } from "@aniany/debug-contracts";
import { at, joined, lengthOf, list, record, row, text } from "./helpers";
import { listBlock, table } from "./authoring";

function coverageBlocks(payload: unknown): ViewBlock[] {
  const coverage = record(record(payload)?.coverage);
  const steps = list(coverage?.steps).map((step) => record(step));
  const blocks: ViewBlock[] = [
    table(
      "步骤覆盖",
      ["stepRef", "beats", "nodes", "semanticRefs"],
      steps.map((step) => [text(step?.stepRef), joined(step?.beats), joined(step?.nodes), joined(step?.semanticRefs)])
    ),
  ];
  const unmatched = list(coverage?.unmatchedBeats).map(text).filter(Boolean);
  if (unmatched.length > 0) blocks.push(listBlock("未匹配 beat", unmatched));
  const unresolved = list(coverage?.unresolvedNodes).map(text).filter(Boolean);
  if (unresolved.length > 0) blocks.push(listBlock("未解析节点", unresolved));
  return blocks;
}

function verificationBlocks(payload: unknown): ViewBlock[] {
  const checks = record(record(payload)?.checks);
  if (!checks) return [];
  const blocks: ViewBlock[] = [
    table(
      "汇总",
      ["指标", "值"],
      [
        ["totalClaims", String(checks.totalClaims ?? "?")],
        ["结论置信", text(checks.conclusionConfidence) || "-"],
      ]
    ),
  ];
  const uncertain = list(checks.uncertainNarrated).map((item) => record(item));
  if (uncertain.length > 0) {
    blocks.push(
      table(
        "讲了但不确定的主张",
        ["beatId", "claimId", "verification"],
        uncertain.map((item) => [text(item?.beatId), text(item?.claimId), text(item?.verification)])
      )
    );
  }
  for (const [key, title] of [
    ["unverified", "未核实"],
    ["conflicting", "矛盾"],
    ["unknownClaimRefs", "未知 claimRefs"],
    ["unbackedSteps", "无支撑步骤"],
  ] as const) {
    const items = list(checks[key]).map(text).filter(Boolean);
    if (items.length > 0) blocks.push(listBlock(title, items));
  }
  return blocks;
}

export const coverageReportAdapter: ArtifactKindAdapter<CoverageReport> = {
  kind: "coverage-report",
  schema: CoverageReportSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    row(rows, "状态", at(payload, "status") as string | undefined);
    row(rows, "步骤", lengthOf(at(payload, "coverage", "steps")));
    row(rows, "未匹配 beat", lengthOf(at(payload, "coverage", "unmatchedBeats")));
    row(rows, "未解析节点", lengthOf(at(payload, "coverage", "unresolvedNodes")));
    return rows;
  },
  blocks: (payload) => coverageBlocks(payload),
  tolerant: true,
  capabilities: { gate: true },
};

export const verificationReportAdapter: ArtifactKindAdapter<VerificationReport> = {
  kind: "verification-report",
  schema: VerificationReportSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    row(rows, "诊断", lengthOf(at(payload, "diagnostics")));
    const checks = at(payload, "checks");
    if (record(checks)) row(rows, "检查项", Object.keys(checks as object).length);
    return rows;
  },
  blocks: (payload) => verificationBlocks(payload),
  tolerant: true,
};
