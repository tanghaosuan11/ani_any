/** C 只读原型：把非 Reference 幕合并成一幕，保留 Reference 独立，验证 Compile 与 Composition 不变量。 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CompiledArtifact, Scene, SceneRepresentation } from "@aniany/contracts";
import { compileDocument } from "@aniany/engine";
import { validateComposition } from "@aniany/debug-core";
import { readFrozenRun, readPayload } from "./lib/frozen-run";
import { profileFor } from "./lib/profiles";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const runId = arg("--run") ?? "run-b0a5ad5b-a666-4a74-b3e6-f61d07a12f4a";
const dir = arg("--dir") ?? "ai-runs/director-baseline";
const out = arg("--out") ?? join("ai-runs", "c-probe", runId);
const run = readFrozenRun(dir, runId);
const composition = readPayload<SceneRepresentation>(run.runDir, run.manifest.outputs?.composition);
if (!run.direction || !run.contentModel || !composition) throw new Error("缺少 Direction/ContentModel/Composition");

const referenceSceneIds = new Set(
  run.direction.scenes.filter((scene) => scene.beats.some((beat) => beat.visual.reference === true)).map((scene) => scene.id)
);
const referenceScenes = composition.document.scenes.filter((scene) => referenceSceneIds.has(scene.id));
const nonReference = composition.document.scenes.filter((scene) => !referenceSceneIds.has(scene.id));
let keptTitle = false;
let keptFlow = false;
const nodes = nonReference.flatMap((scene) =>
  scene.nodes.filter((node) => {
    if (node.layoutIntent?.region === "title") {
      if (keptTitle) return false;
      keptTitle = true;
      return true;
    }
    if (node.componentType === "flowchart") {
      if (keptFlow) return false;
      keptFlow = true;
      return true;
    }
    return true;
  })
);
const beats = nonReference.flatMap((scene) =>
  scene.beats.map((beat) => ({
    ...beat,
    partChanges: undefined,
    emphasis: undefined,
    spotlight: undefined,
    timeline: undefined,
  }))
);
const merged: Scene = {
  id: "scene-c",
  layout: { template: "board", widthBudget: "viewport" },
  nodes,
  beats,
};
const document = { ...composition.document, scenes: [...referenceScenes, merged] };
const profile = profileFor(run.meta?.domain ?? "general");
const artifact: CompiledArtifact = compileDocument(document, profile.compileSettings);
const mergedRepresentation: SceneRepresentation = { ...composition, document };
const findings = validateComposition({
  direction: run.direction,
  contentModel: run.contentModel,
  scene: mergedRepresentation,
  ...(run.flowPlan ? { flow: run.flowPlan } : {}),
  ...(run.scenarios ? { scenario: run.scenarios } : {}),
  ...(run.figurePlans ? { figure: run.figurePlans } : {}),
});

mkdirSync(out, { recursive: true });
writeFileSync(join(out, "merged-scene.json"), `${JSON.stringify(mergedRepresentation, null, 2)}\n`, "utf-8");
writeFileSync(join(out, "playable.json"), artifact.playable, "utf-8");
const report = {
  schemaVersion: "director-c-probe/1",
  runId,
  scenesBefore: composition.document.scenes.length,
  scenesAfter: document.scenes.length,
  referenceScenes: referenceScenes.length,
  mergedNodes: nodes.length,
  mergedBeats: beats.length,
  compile: { ok: artifact.ok, issues: artifact.issues.map((issue) => issue.message) },
  findings: findings.map((item) => ({ code: item.code, severity: item.severity, message: item.message })),
};
writeFileSync(join(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf-8");
console.log(
  `${runId.slice(0, 12)} | scenes ${report.scenesBefore}→${report.scenesAfter} | nodes ${nodes.length} | beats ${beats.length} | ` +
    `compile ${artifact.ok ? "ok" : "fail"} | findings ${findings.length} | ${out}`
);
if (!artifact.ok || findings.some((item) => item.severity === "error")) process.exitCode = 1;
