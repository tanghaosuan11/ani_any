import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CompiledArtifact, ContentModel, DirectionPlan, SceneRepresentation } from "@aniany/contracts";
import { recomputeRun } from "../scripts/lib/live-run";

/**
 * 回归防线：冻结的真实运行（只含模型阶段产物）按当前代码现算确定性阶段，
 * 与快照比对。行为不变的整改必须零变化；改变行为的整改需逐项审阅快照 diff。
 * 新增用例：pnpm freeze-run <runId>。
 */

const FIXTURES = join(process.cwd(), "tests", "fixtures", "runs");
const clip = (text: string | undefined, n = 48) => (text ?? "").slice(0, n);

async function summarize(runId: string) {
  const { manifest, store } = await recomputeRun(runId, FIXTURES);
  const payload = async <T>(stageId: string): Promise<T | undefined> => {
    const ref = manifest.outputs[stageId];
    return ref ? ((await store.read(ref)).payload as T) : undefined;
  };
  const content = await payload<ContentModel>("content-model");
  const direction = await payload<DirectionPlan>("direction");
  const representation = await payload<SceneRepresentation>("composition");
  const compiled = await payload<CompiledArtifact>("compile");
  const playable = compiled ? (JSON.parse(compiled.playable) as { duration: number; timeline: Array<{ kind: string }>; interactions?: unknown[] }) : undefined;
  const counts: Record<string, number> = {};
  for (const entry of playable?.timeline ?? []) counts[entry.kind] = (counts[entry.kind] ?? 0) + 1;

  return {
    stages: manifest.stageRuns.map((s) => `${s.stageId}:${s.status}`),
    content: content && {
      kind: content.kind,
      material: (content.material ?? []).map((b) => b.id),
      steps: (content.steps ?? []).map((s) => ({
        id: s.id,
        ...(s.kind ? { kind: s.kind } : {}),
        ...(s.verdict ? { verdict: s.verdict } : {}),
        ...(s.subject ? { subject: s.subject } : {}),
        ...(s.title ? { title: s.title } : {}),
        ...(s.formula ? { formula: s.formula } : {}),
        refs: (s.refs ?? []).length,
        description: clip(s.description),
      })),
    },
    direction: direction && direction.scenes.map((scene) => ({
      id: scene.id,
      role: scene.role,
      beats: scene.beats.map((b) => ({
        id: b.id,
        step: b.contentStepRef,
        narration: clip(b.narration.text),
        sentences: b.narration.sentences.length,
        capabilities: b.visual.requiredCapabilities,
        ...(b.visual.annotations ? { annotations: b.visual.annotations.map((a) => a.meaning) } : {}),
        ...(b.visual.revisit ? { revisit: b.visual.revisit.length } : {}),
        ...(b.visual.reference ? { reference: true } : {}),
        ...(b.interactionIntents.length > 0 ? { interactions: b.interactionIntents.map((i) => i.purpose) } : {}),
      })),
    })),
    document: representation && {
      scenes: representation.document.scenes.map((scene) => ({
        id: scene.id,
        template: scene.layout.template,
        nodes: scene.nodes.map((n) => `${n.id}:${n.componentType}${n.layoutIntent?.region ? `@${n.layoutIntent.region}` : ""}${n.layoutIntent?.attach ? `^${n.layoutIntent.attach.part}` : ""}`),
        beats: scene.beats.map((b) => ({
          id: b.id,
          ...(b.emphasis ? { emphasis: b.emphasis } : {}),
          ...(b.partChanges ? { partChanges: b.partChanges.length } : {}),
        })),
      })),
      ui: (representation.document.ui?.nodes ?? []).map((n) => `${n.id}:${n.componentType}`),
    },
    playable: playable && {
      ok: compiled!.ok,
      issues: compiled!.issues.map((i) => `${i.severity} ${i.code}`),
      duration: playable.duration,
      timeline: counts,
      interactions: playable.interactions ?? [],
      sha256: createHash("sha256").update(compiled!.playable).digest("hex").slice(0, 16),
    },
  };
}

describe("回归：冻结的真实运行按当前代码现算", () => {
  for (const runId of readdirSync(FIXTURES)) {
    it(runId, async () => {
      const summary = await summarize(runId);
      await expect(`${JSON.stringify(summary, null, 2)}\n`).toMatchFileSnapshot(join("__snapshots__", "regression", `${runId}.json`));
    });
  }
});
