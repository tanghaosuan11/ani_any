/** 默认路径批量回归：只读现算每个 run 的 ContentModel → Composition → Compile，并做 render-qa。 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CompiledArtifact, ContentModel, DirectionPlan, FigurePlanBundle, FlowPlanBundle, KnowledgePack, SceneRepresentation, ScenarioBundle, SourceBundle } from "@aniany/contracts";
import { contentStats, defineContentModelStage, validateContent } from "@aniany/authoring";
import { validateComposition } from "@aniany/debug-core";
import { renderQa } from "@aniany/horizontal";
import { computeRunPlayable, readRunMeta, recomputeRun } from "./lib/live-run";
import { createPlaywrightQaRunner } from "./lib/render-qa-runner";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const ids = (arg("--runs") ?? "").split(",").filter(Boolean);
if (ids.length === 0) {
  console.error("用法：pnpm director:default-eval --runs id1,id2 [--render] [--out dir]");
  process.exit(1);
}
const out = arg("--out") ?? "ai-runs/default-eval";
const runner = process.argv.includes("--render") ? createPlaywrightQaRunner() : undefined;
const stage = defineContentModelStage();
const rows: Array<Record<string, unknown>> = [];

for (const runId of ids) {
  try {
    const meta = readRunMeta(runId);
    const recomputed = await recomputeRun(runId);
    const read = async <T>(kind: string): Promise<T | undefined> => {
      const ref = recomputed.manifest.outputs[kind];
      return ref ? ((await recomputed.store.read(ref)).payload as T) : undefined;
    };
    const knowledge = await read<KnowledgePack>("knowledge");
    const contentModel = await read<ContentModel>("content-model");
    const direction = await read<DirectionPlan>("direction");
    const composition = await read<SceneRepresentation>("composition");
    const compile = await read<CompiledArtifact>("compile");
    const source = await read<SourceBundle>("source");
    const flow = await read<FlowPlanBundle>("flow-plan");
    const scenario = await read<ScenarioBundle>("scenario");
    const figure = await read<FigurePlanBundle>("figure-plan");
    if (!knowledge || !contentModel || !direction || !composition || !compile || !source) {
      rows.push({ runId, question: meta.question, error: "缺少 ContentModel/Direction/Composition/Compile" });
      continue;
    }
    const contentAudit = validateContent(knowledge, contentModel);
    const invariants = validateComposition({
      direction,
      contentModel,
      scene: composition,
      ...(flow ? { flow } : {}),
      ...(scenario ? { scenario } : {}),
      ...(figure ? { figure } : {}),
    });
    const playable = await computeRunPlayable(runId);
    const render = runner ? await renderQa(compile, [{ width: 1920, height: 1080 }], runner) : undefined;
    let coverageLoss = false;
    let stepsBefore: number | undefined;
    let claimRefsBefore: number | undefined;
    let relationRefsBefore: number | undefined;
    if ((knowledge.explanationUnits?.length ?? 0) > 0) {
      const { explanationUnits: _units, ...withoutUnits } = knowledge;
      const [withResult, withoutResult] = await Promise.all([
        stage.execute(undefined as never, { knowledge, source }),
        stage.execute(undefined as never, { knowledge: withoutUnits, source }),
      ]);
      if (withResult.status === "succeeded" && withoutResult.status === "succeeded") {
        const before = contentStats(withoutResult.output);
        const after = contentStats(withResult.output);
        stepsBefore = before.steps;
        claimRefsBefore = before.referencedClaims;
        relationRefsBefore = before.referencedRelations;
        coverageLoss = after.referencedClaims < before.referencedClaims || after.referencedRelations < before.referencedRelations;
      }
    }
    const contentErrors = contentAudit.diagnostics.filter((item) => item.severity === "error").length;
    const invariantErrors = invariants.filter((item) => item.severity === "error").length;
    const renderStatus = render?.status ?? "not-run";
    const pass = contentErrors === 0 && invariantErrors === 0 && compile.ok && playable.ok && renderStatus !== "fail" && !coverageLoss;
    const stats = contentStats(contentModel);
    const row = {
      runId,
      question: meta.question,
      kind: contentModel.kind,
      versions: Object.fromEntries(recomputed.manifest.stageRuns.map((stage) => [stage.stageId, stage.implementationVersion])),
      units: knowledge.explanationUnits?.length ?? 0,
      steps: stats.steps,
      claimRefs: stats.referencedClaims,
      relationRefs: stats.referencedRelations,
      coverageLoss,
      stepsBefore: stepsBefore ?? null,
      claimRefsBefore: claimRefsBefore ?? null,
      relationRefsBefore: relationRefsBefore ?? null,
      contentErrors,
      invariants: invariants.length,
      invariantErrors,
      compile: { ok: compile.ok, issues: compile.issues.map((item) => item.message) },
      render: renderStatus,
      fallback: "unknown",
      pass,
    };
    rows.push(row);
    const v = row.versions as Record<string, string | undefined>;
    console.log(
      `${runId.slice(0, 12)} | ${contentModel.kind} | K${v.knowledge}/C${v["content-model"]}/D${v.direction} | ` +
        `units ${row.units} | claims ${row.claimRefs} | rels ${row.relationRefs} | scenes ${composition.document.scenes.length} | ` +
        `contentErr ${contentErrors} | invErr ${invariantErrors} | compile ${compile.ok ? "ok" : "fail"} | render ${renderStatus}` +
        `${coverageLoss ? " | COVERAGE LOSS" : ""} | ${pass ? "PASS" : "FAIL"}`
    );
  } catch (error) {
    rows.push({ runId, error: error instanceof Error ? error.message : String(error) });
    console.log(`${runId.slice(0, 12)} | ERROR ${error instanceof Error ? error.message : String(error)}`);
  }
}

await runner?.dispose();
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "summary.json"), `${JSON.stringify({ schemaVersion: "director-default-eval/1", rows }, null, 2)}\n`, "utf-8");
const failed = rows.filter((row) => row.pass !== true).length;
console.log(`summary: ${rows.length} 条，${failed} 条未通过 → ${out}/summary.json`);
if (failed > 0) process.exitCode = 1;
