/** A2 预览：把 A1 units 投影成现有 Step，重跑 Direction + Composition，只写独立目录。 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DirectionPlan } from "@aniany/contracts";
import {
  applyExplanationUnits,
  ExplanationUnitsFileSchema,
  planDirected,
  validateContent,
} from "@aniany/authoring";
import {
  diffSnapshots,
  snapshotDirectionPlan,
  snapshotSceneRepresentation,
  type Change,
} from "@aniany/debug-core";
import type { FrozenBaseline } from "./lib/director-baseline";
import { readFrozenRun, readJson } from "./lib/frozen-run";
import { replayInputsOf } from "./lib/director-replay";
import { directionPolicyFor, profileFor } from "./lib/profiles";
import { recordedComposition, replayCompositionForRun } from "./lib/composition-replay";
import { replayCompile } from "./lib/compile-replay";
import { renderQa } from "@aniany/horizontal";
import { createPlaywrightQaRunner } from "./lib/render-qa-runner";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function structural(plan: DirectionPlan) {
  const { diagnostics: _diagnostics, ...rest } = snapshotDirectionPlan(plan);
  return rest;
}

function unitCoverage(units: ReadonlyArray<{ claimRefs?: readonly string[] }>, mustExplain: readonly string[]) {
  const used = new Set(units.flatMap((unit) => unit.claimRefs ?? []));
  return {
    covered: mustExplain.filter((id) => used.has(id)),
    missing: mustExplain.filter((id) => !used.has(id)),
  };
}

function refList(refs?: readonly string[]): string {
  return refs && refs.length > 0 ? ` [${refs.join(", ")}]` : "";
}

function mustExplainMapFrom(path: string): Record<string, string[]> | undefined {
  const raw = readJson<unknown>(path);
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as { runs?: unknown } & Record<string, unknown>;
  const map: Record<string, string[]> = {};
  if (Array.isArray(value.runs)) {
    for (const item of value.runs) {
      if (!item || typeof item !== "object") continue;
      const run = item as { runId?: unknown; claimIds?: unknown };
      if (typeof run.runId === "string" && Array.isArray(run.claimIds)) {
        map[run.runId] = run.claimIds.filter((id): id is string => typeof id === "string");
      }
    }
  } else {
    for (const [key, ids] of Object.entries(value)) {
      if (Array.isArray(ids)) map[key] = ids.filter((id): id is string => typeof id === "string");
    }
  }
  return Object.keys(map).length > 0 ? map : undefined;
}

const baseline = arg("--baseline") ?? "ai-runs/director-baseline";
const a1Dir = arg("--a1") ?? "ai-runs/a1";
const out = arg("--out") ?? "ai-runs/a2";
const only = arg("--runs")?.split(",").filter(Boolean);
const mustExplainPath = arg("--must-explain");
const mustExplainMap = mustExplainPath ? mustExplainMapFrom(mustExplainPath) : undefined;
if (mustExplainPath && !mustExplainMap) {
  console.error(`must-explain 文件无法解析：${mustExplainPath}`);
  process.exit(1);
}
const qaRunner = process.argv.includes("--render-qa") ? createPlaywrightQaRunner() : undefined;
const includeBaseline = process.argv.includes("--include-baseline");
const manifest = readJson<FrozenBaseline>(join(baseline, "manifest.json"));
if (!manifest || (manifest.schemaVersion !== "director-baseline/1" && manifest.schemaVersion !== "director-baseline/2")) {
  console.error(`${baseline} 不是 director-baseline/1 或 /2`);
  process.exit(1);
}

let projectedRuns = 0;
let structuralErrors = 0;
let compositionFindings = 0;
let compositionErrors = 0;
let compileFailures = 0;
let a0ReasonsTotal = 0;
let a1UnitsTotal = 0;
let a0RelationRefsTotal = 0;
let a1RelationRefsTotal = 0;
let a0TextTotal = 0;
let a1TextTotal = 0;
let unsupportedTotal = 0;
let renderFailures = 0;
let renderSkipped = 0;
let baselineRuns = 0;
const composedRunIds: string[] = [];

for (const frozen of manifest.runs) {
  if (only && !only.includes(frozen.runId)) continue;
  const run = readFrozenRun(baseline, frozen.runId);
  if (!run.contentModel || !run.knowledge) {
    console.log(`${frozen.runId} | 跳过：缺少 ContentModel 或 Knowledge`);
    continue;
  }
  const unitsFile = readJson<unknown>(join(a1Dir, frozen.runId, "units.json"));
  const a1Meta = readJson<{ promptVersion?: string; strictDraft?: boolean; maxLengthRatio?: number | null }>(
    join(a1Dir, frozen.runId, "meta.json")
  );
  const parsed = ExplanationUnitsFileSchema.safeParse(unitsFile);
  const units = parsed.success ? parsed.data.units : [];
  const applied = parsed.success ? applyExplanationUnits(run.contentModel, units, run.knowledge) : undefined;
  const useBaseline = !applied?.ok;
  if (useBaseline && !includeBaseline) {
    const reason = parsed.success
      ? `投影失败（${applied && !applied.ok ? applied.diagnostics.map((item) => item.code).join(",") : "unknown"}）`
      : "A1 units 不存在或不合格";
    console.log(`${frozen.runId} | 跳过：${reason}`);
    continue;
  }
  const mode = useBaseline ? "baseline" : "a1";
  const projectable = applied?.ok ? applied.model : run.contentModel;
  if (useBaseline) baselineRuns++;
  const replayInputs = frozen.replay ?? replayInputsOf(run.runDir);
  const profile = profileFor(replayInputs?.domain ?? run.meta?.domain ?? "general");
  const capability = replayInputs?.capability ?? profile.capabilitySnapshot;
  const policy =
    replayInputs?.policy ??
    directionPolicyFor(profile, run.meta?.knowledgeConcepts !== undefined ? { knowledgeConcepts: run.meta.knowledgeConcepts } : {});
  const projectedPlan = planDirected({ contentModel: projectable, capability, frame: projectable.frame, policy }).plan;
  const composition = await replayCompositionForRun(run, projectedPlan, projectable);

  const directionChanges: Change[] = [];
  if (run.direction) diffSnapshots(structural(run.direction), structural(projectedPlan), "direction", directionChanges);
  const recordedScene = recordedComposition(run);
  const sceneChanges: Change[] = [];
  if (recordedScene && composition.representation) {
    diffSnapshots(snapshotSceneRepresentation(recordedScene), snapshotSceneRepresentation(composition.representation), "scene", sceneChanges);
  }
  const compile = composition.representation
    ? await replayCompile(composition.representation, run.meta?.domain)
    : { ok: false, error: composition.error ?? "没有 SceneRepresentation" };
  const render = qaRunner && compile.artifact
    ? await renderQa(compile.artifact, [{ width: 1920, height: 1080 }], qaRunner)
    : undefined;
  const renderStatus = render?.status ?? "not-run";

  const dir = join(out, frozen.runId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "direction.json"), `${JSON.stringify(projectedPlan, null, 2)}\n`, "utf-8");
  if (composition.representation) {
    writeFileSync(join(dir, "scene.json"), `${JSON.stringify(composition.representation, null, 2)}\n`, "utf-8");
  }
  if (compile.artifact) {
    writeFileSync(join(dir, "playable.json"), compile.artifact.playable, "utf-8");
  }
  const claimIds = new Set(run.knowledge.claims.map((claim) => claim.id));
  const fromFile = mustExplainMap?.[frozen.runId]?.filter((id) => claimIds.has(id));
  const mustExplain = fromFile ?? [...new Set((run.knowledge.conclusion?.explanationClaimRefs ?? []).flat())];
  const mustExplainSource = fromFile ? "file" : "knowledge.conclusion.explanationClaimRefs";
  const a0 = validateContent(run.knowledge, run.contentModel, mustExplain);
  const a2 = validateContent(run.knowledge, projectable, mustExplain);
  const a1 = unitCoverage(units, mustExplain);
  // A1 重排解释后，旧 explanation 索引不再对应 reason Step；这类 warning 是预期的，
  // 结构错误单独计数，避免把 A2 误判为回归。
  const legacyAlignment = new Set([
    "EXPLANATION_REF_NOT_PROJECTED",
    "EXPLANATION_STEP_MISSING",
    "EXPLANATION_REFS_LENGTH_MISMATCH",
    "EXPLANATION_UNKNOWN_CLAIM",
  ]);
  const a2Structural = a2.diagnostics.filter((item) => !legacyAlignment.has(item.code));
  const a0Reasons = (run.contentModel.steps ?? []).filter((step) => step.kind === "reason");
  const a0ClaimRefs = new Set(a0Reasons.flatMap((step) => step.claimRefs ?? []));
  const a0RelationRefs = new Set(a0Reasons.flatMap((step) => step.relationRefs ?? []));
  const a0TextLength = a0Reasons.reduce((sum, step) => sum + (step.description?.length ?? 0), 0);
  const a1ClaimRefs = new Set(units.flatMap((unit) => unit.claimRefs ?? []));
  const a1RelationRefs = new Set(units.flatMap((unit) => unit.relationRefs ?? []));
  const a1TextLength = units.reduce((sum, unit) => sum + unit.text.length, 0);
  const roles: Record<string, number> = {};
  for (const unit of units) {
    const key = unit.role ?? "unset";
    roles[key] = (roles[key] ?? 0) + 1;
  }
  const unsupported = units.filter(
    (unit) => (unit.claimRefs?.length ?? 0) === 0 && (unit.relationRefs?.length ?? 0) === 0
  ).length;
  const textDeltaPct = a0TextLength === 0 ? null : Math.round(((a1TextLength - a0TextLength) / a0TextLength) * 100);
  const report = {
    runId: frozen.runId,
    question: run.meta?.question ?? frozen.question,
    units: units.length,
    baselineSteps: run.contentModel.steps?.length ?? 0,
    projectedSteps: projectable.steps?.length ?? 0,
    a1: {
      promptVersion: a1Meta?.promptVersion ?? "unknown",
      strictDraft: a1Meta?.strictDraft ?? false,
      maxLengthRatio: a1Meta?.maxLengthRatio ?? null,
    },
    mode,
    projection: applied?.ok
      ? {
          reused: applied.projection.reused.length,
          created: applied.projection.created.length,
          dropped: applied.projection.dropped,
        }
      : { reused: 0, created: 0, dropped: [] },
    directionChanges: directionChanges.length,
    sceneChanges: sceneChanges.length,
    evaluation: {
      mustExplainSource,
      mustExplain,
      a0: {
        reasonSteps: a0Reasons.length,
        claimRefs: a0ClaimRefs.size,
        relationRefs: a0RelationRefs.size,
        textLength: a0TextLength,
        covered: a0.mustExplain.covered.length,
        missing: a0.mustExplain.missing,
        chains: a0.chain.chains,
        unknown: a0.chain.unknown,
        diagnostics: a0.diagnostics.length,
        errors: a0.diagnostics.filter((item) => item.severity === "error").length,
      },
      a1: {
        units: units.length,
        claimRefs: a1ClaimRefs.size,
        relationRefs: a1RelationRefs.size,
        textLength: a1TextLength,
        roles,
        unsupported,
        covered: a1.covered.length,
        missing: a1.missing,
      },
      delta: {
        units: units.length - a0Reasons.length,
        claimRefs: a1ClaimRefs.size - a0ClaimRefs.size,
        relationRefs: a1RelationRefs.size - a0RelationRefs.size,
        textLengthPct: textDeltaPct,
      },
      a2: {
        reasonSteps: (projectable.steps ?? []).filter((step) => step.kind === "reason").length,
        covered: a2.mustExplain.covered.length,
        missing: a2.mustExplain.missing,
        chains: a2.chain.chains,
        unknown: a2.chain.unknown,
        diagnostics: a2.diagnostics.length,
        alignmentWarnings: a2.diagnostics.length - a2Structural.length,
        structuralDiagnostics: a2Structural.length,
        errors: a2Structural.filter((item) => item.severity === "error").length,
      },
    },
    composition: {
      ok: composition.ok,
      scenes: composition.representation?.document.scenes.length ?? 0,
      findings: composition.findings.length,
      errors: composition.findings.filter((item) => item.severity === "error").length,
      codes: [...new Set(composition.findings.map((item) => item.code))],
      ...(composition.error ? { error: composition.error } : {}),
    },
    compile: { ok: compile.ok, ...(compile.error ? { error: compile.error } : {}) },
    render: { status: renderStatus },
  };
  writeFileSync(join(dir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf-8");
  const review: string[] = [`# A2 评审 · ${report.runId} · ${report.question}`, "", "## A0 Knowledge explanation", ""];
  const explanation = run.knowledge.conclusion?.explanation ?? [];
  if (explanation.length === 0) review.push("- 无");
  explanation.forEach((text, index) => {
    review.push(`${index + 1}. ${text}${refList(run.knowledge!.conclusion?.explanationClaimRefs?.[index])}`);
  });
  review.push("", "## A0 ContentModel reason", "");
  for (const step of run.contentModel.steps ?? []) {
    if (step.kind === "reason") review.push(`- ${step.id}${refList(step.claimRefs)} ${step.description ?? ""}`);
  }
  review.push("", "## A1 units", "");
  for (const unit of units) {
    review.push(
      `- ${unit.id}${unit.role ? ` (${unit.role})` : ""}${refList(unit.claimRefs)}${refList(unit.relationRefs)} ${unit.text}`
    );
  }
  review.push("", "## A2 projected reason", "");
  for (const step of projectable.steps ?? []) {
    if (step.kind === "reason") review.push(`- ${step.id}${refList(step.claimRefs)} ${step.description ?? ""}`);
  }
  review.push(
    "",
    "## 指标",
    "",
    `- units: ${report.units}`,
    `- A0 reasons: ${a0Reasons.length}, claims ${a0ClaimRefs.size}, relations ${a0RelationRefs.size}, text ${a0TextLength}`,
    `- A1 units: ${units.length}, claims ${a1ClaimRefs.size}, relations ${a1RelationRefs.size}, text ${a1TextLength}`,
    `- A1 roles: ${Object.entries(roles).map(([key, value]) => `${key}=${value}`).join(", ")}；无依据 ${unsupported}`,
    `- delta: units ${report.evaluation.delta.units}, claimRefs ${report.evaluation.delta.claimRefs}, relationRefs ${report.evaluation.delta.relationRefs}, text ${textDeltaPct === null ? "n/a" : `${textDeltaPct}%`}`,
    `- steps: ${report.baselineSteps} → ${report.projectedSteps}`,
    `- projection: reused ${report.projection.reused}, created ${report.projection.created}, dropped ${report.projection.dropped.length}`,
    `- Direction changes: ${report.directionChanges}`,
    `- Scene changes: ${report.sceneChanges}`,
    `- Composition findings: ${report.composition.findings}（error ${report.composition.errors}）`,
    `- Compile: ${compile.ok ? "ok" : `fail:${compile.error ?? "?"}`}`
  );
  writeFileSync(join(dir, "review.md"), `${review.join("\n")}\n`, "utf-8");
  projectedRuns++;
  structuralErrors += report.evaluation.a2.errors;
  compositionFindings += report.composition.findings;
  compositionErrors += report.composition.errors;
  compileFailures += compile.ok ? 0 : 1;
  renderFailures += renderStatus === "fail" ? 1 : 0;
  renderSkipped += renderStatus === "skipped" ? 1 : 0;
  if (mode === "a1") {
    a0ReasonsTotal += a0Reasons.length;
    a1UnitsTotal += units.length;
    a0RelationRefsTotal += a0RelationRefs.size;
    a1RelationRefsTotal += a1RelationRefs.size;
    a0TextTotal += a0TextLength;
    a1TextTotal += a1TextLength;
    unsupportedTotal += unsupported;
  }
  composedRunIds.push(frozen.runId);
  if (mode === "baseline") {
    console.log(
      `${frozen.runId.slice(0, 12)} | baseline passthrough | steps ${report.baselineSteps}→${report.projectedSteps} | ` +
        `D Δ${report.directionChanges} | S Δ${report.sceneChanges} | scenes ${report.composition.scenes} | ` +
        `Composition ${report.composition.findings}（error ${report.composition.errors}） | ` +
        `Compile ${compile.ok ? "ok" : `fail:${compile.error ?? "?"}`} | Render ${renderStatus}`
    );
  } else {
    console.log(
      `${frozen.runId.slice(0, 12)} | units ${report.units} | steps ${report.baselineSteps}→${report.projectedSteps} | ` +
        `D Δ${report.directionChanges} | S Δ${report.sceneChanges} | scenes ${report.composition.scenes} | ` +
        `must-explain A0 ${a0.mustExplain.covered.length}/${mustExplain.length} → A1 ${a1.covered.length}/${mustExplain.length} → ` +
        `A2 ${a2.mustExplain.covered.length}/${mustExplain.length} | ` +
        `A1 拍 ${a0Reasons.length}→${units.length} rel ${a0RelationRefs.size}→${a1RelationRefs.size} ` +
        `len ${textDeltaPct === null ? "n/a" : `${textDeltaPct}%`} | ` +
        `结构 error ${report.evaluation.a2.errors} | ` +
        `旧对齐 warning ${report.evaluation.a2.alignmentWarnings} | Composition ${report.composition.findings}（error ${report.composition.errors}） | ` +
        `Compile ${compile.ok ? "ok" : `fail:${compile.error ?? "?"}`} | Render ${renderStatus}`
    );
  }
}

mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, "summary.json"),
  `${JSON.stringify(
    {
      schemaVersion: "director-a2/1",
      runs: composedRunIds.length,
      baselineRuns,
      runIds: composedRunIds,
      structuralErrors,
      compositionFindings,
      compositionErrors,
      compileFailures,
      renderFailures,
      renderSkipped,
      a0Reasons: a0ReasonsTotal,
      a1Units: a1UnitsTotal,
      a0RelationRefs: a0RelationRefsTotal,
      a1RelationRefs: a1RelationRefsTotal,
      a0TextLength: a0TextTotal,
      a1TextLength: a1TextTotal,
      textDeltaPct: a0TextTotal === 0 ? null : Math.round(((a1TextTotal - a0TextTotal) / a0TextTotal) * 100),
      unsupportedUnits: unsupportedTotal,
    },
    null,
    2
  )}\n`,
  "utf-8"
);
console.log(
  `summary: ${projectedRuns} 条投影（baseline passthrough ${baselineRuns}）；结构 error ${structuralErrors}；Composition 发现 ${compositionFindings}（error ${compositionErrors}）；` +
    `Compile 失败 ${compileFailures}；Render 失败 ${renderFailures} / skipped ${renderSkipped}`
);
console.log(
  `A1 汇总: 拍 ${a0ReasonsTotal}→${a1UnitsTotal}；relationRefs ${a0RelationRefsTotal}→${a1RelationRefsTotal}；` +
    `长度 ${a0TextTotal}→${a1TextTotal}（${a0TextTotal === 0 ? "n/a" : `${Math.round(((a1TextTotal - a0TextTotal) / a0TextTotal) * 100)}%`}）；无依据 ${unsupportedTotal}`
);
await qaRunner?.dispose();
if (structuralErrors > 0 || compositionErrors > 0 || compileFailures > 0 || renderFailures > 0) process.exitCode = 1;
console.log(`A2 预览输出：${out}；不是 Go 结论，仍需成对盲评与 Composition 细查。`);
