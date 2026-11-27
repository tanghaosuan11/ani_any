/** B1 对照：默认 section 切幕 vs contentFamily 分组；只读，不判定优劣。 */
import { writeFileSync } from "node:fs";
import { runB1Experiment } from "./lib/director-experiment";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const baseline = arg("--baseline") ?? "ai-runs/director-baseline";
const json = process.argv.includes("--json");
const out = arg("--out");
const report = await runB1Experiment(baseline);
if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`baseline: ${baseline}`);
  console.log("runId | 默认 幕/拍/单拍/最长 | contentFamily 幕/拍/单拍/最长 | 移动 | 重放 | Composition 默认/实验 场景·发现 | Compile");
  for (const row of report.runs) {
    const base = row.layout.default;
    const experiment = row.layout.experiment;
    const composition = row.composition;
    console.log(
      `${row.runId.slice(0, 12)} | ${base.scenes}/${base.beats}/${base.singleBeatScenes}/${base.maxSceneBeats} | ` +
        `${experiment.scenes}/${experiment.beats}/${experiment.singleBeatScenes}/${experiment.maxSceneBeats} | ` +
        `${row.movedSteps} | ${row.replay} | ${composition.default.scenes}/${composition.default.findings} → ` +
        `${composition.experiment.scenes}/${composition.experiment.findings}` +
        (composition.experiment.error ? ` (${composition.experiment.error})` : "") +
        ` | ${composition.default.compile.ok ? "ok" : `fail:${composition.default.compile.error ?? "?"}`}/` +
        `${composition.experiment.compile.ok ? "ok" : `fail:${composition.experiment.compile.error ?? "?"}`}`
    );
  }
  const summary = report.summary;
  const frozen = report.runs.filter((row) => row.replaySource === "frozen").length;
  console.log(
    `summary: ${summary.runs} 条；重放一致 ${summary.replayMatch}/${summary.runs}；` +
      `幕 Δ${summary.sceneDelta}；单拍幕 Δ${summary.singleBeatDelta}；最长幕 Δ${summary.maxSceneBeatsDelta}；移动 Step ${summary.movedSteps}`
  );
  console.log(
    `Composition: 重放 ${summary.compositionReplay}/${summary.runs}；场景 Δ${summary.compositionSceneDelta}；` +
      `发现 Δ${summary.compositionFindingsDelta}；新增发现 ${summary.newFindingRuns} 条；error ${summary.experimentErrors}`
  );
  console.log(
    `Compile: 重放 ${summary.compileReplay}/${summary.runs}；实验失败 ${summary.experimentCompileFailures} 条`
  );
  const newCodes = new Set<string>();
  for (const row of report.runs) {
    for (const code of row.composition.experiment.codes) {
      if (!row.composition.default.codes.includes(code)) newCodes.add(code);
    }
  }
  if (newCodes.size > 0) console.log(`新增发现: ${[...newCodes].join(", ")}`);
  console.log(`Replay 输入：frozen ${frozen}/${summary.runs}；其余为按当前 profile 重建。`);
  console.log("只读对照，不判定优劣；B1 结论仍需成对盲评与实际渲染检查。");
}
