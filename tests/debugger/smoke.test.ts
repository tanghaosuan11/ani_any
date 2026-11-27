import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "@aniany/runtime";
import { DebugSource } from "../../scripts/lib/debug/source";
import { buildOverlay } from "@aniany/debug-core";
import { renderStageView } from "@aniany/debug-core";

const FIXTURES = join(process.cwd(), "tests", "fixtures", "runs");

describe("Debugger 数据源 smoke（冻结运行）", () => {
  it("列出 fixture 并逐阶段构建视图", async () => {
    const source = new DebugSource(FIXTURES);
    const runs = await source.list();
    expect(runs.length).toBeGreaterThan(1);
    const run = runs[0]!;

    const detail = await source.open(run.runId, { mode: "auto" });
    expect(detail.manifest.stageRuns.length).toBeGreaterThan(0);
    expect(detail.mode).toBe("live");

    for (const stageRun of detail.manifest.stageRuns) {
      const stage = await source.stage(run.runId, stageRun.stageId);
      expect(stage.stageId).toBe(stageRun.stageId);
      const view = renderStageView(stage);
      expect(view.diagnostics.filter((item) => item.code === "DEBUG_VIEW_FALLBACK")).toEqual([]);
    }

    const playable = await source.playable(run.runId);
    expect(typeof playable).toBe("string");

    const engine = new PlaybackEngine(playable!);
    engine.seek(engine.duration * 0.6);
    const overlay = buildOverlay(engine);
    expect(overlay.boxes.length).toBeGreaterThan(0);
    expect(overlay.safeArea.width).toBeGreaterThan(0);
    const node = engine.nodes.find((candidate) => candidate.kind !== "transform" && Boolean(candidate.id));
    const nodeId = node && node.kind !== "transform" ? node.id : undefined;
    expect(nodeId).toBeTruthy();
    const trace = await source.trace(run.runId, nodeId!);
    expect(trace.found).toBe(true);
    expect(trace.steps[0]?.stage).toBe("compile");

    const composition = await source.stage(run.runId, "composition");
    const compositionView = renderStageView(composition);
    const components = compositionView.blocks.find((block) => block.kind === "components");
    expect(components?.kind).toBe("components");
    if (components?.kind === "components") {
      expect(components.items.length).toBeGreaterThan(0);
      expect(components.items[0]?.componentType).toBeTruthy();
    }
    const representation = composition.envelope?.payload as
      | { nodeBindings?: Array<{ nodeId: string }> }
      | undefined;
    const local = representation?.nodeBindings?.[0]?.nodeId;
    if (local) {
      const bound = engine.nodes.find(
        (candidate) => candidate.kind !== "transform" && candidate.id?.endsWith(`:${local}`)
      );
      const boundId = bound && bound.kind !== "transform" ? bound.id : undefined;
      if (boundId) {
        const boundTrace = await source.trace(run.runId, boundId);
        expect(boundTrace.steps.map((step) => step.stage)).toEqual(
          expect.arrayContaining(["compile", "composition", "direction"])
        );
      }
    }

    const diff = await source.diff(run.runId, runs[1]!.runId);
    expect(diff.stages.length).toBeGreaterThan(0);
    expect(diff.stages.some((stage) => stage.before || stage.after)).toBe(true);
  }, 60_000);

  it("拒绝不安全的 runId，不碰目录外路径", async () => {
    const source = new DebugSource(FIXTURES);
    await expect(source.open("../package")).rejects.toThrow(/runId 不合法/);
    await expect(source.open("_internal")).rejects.toThrow(/runId 不合法/);
  });
});
