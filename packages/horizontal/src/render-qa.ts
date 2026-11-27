import type { CompiledArtifact, RenderQaReport } from "@aniany/contracts";

/**
 * render-qa 横向能力：输入 CompiledArtifact + viewport 矩阵。
 * 失败不回滚 artifact。v1 无真实 renderer，注入 renderer 前返回 not-run。
 */

export interface Viewport {
  width: number;
  height: number;
}

export interface RendererQaRunner {
  run(playable: string, viewport: Viewport): Promise<"pass" | "fail" | "skipped">;
}

/** 兼容别名：报告的具体类型由 contracts 的 schema 推导。 */
export type RenderQaReportConcrete = RenderQaReport;

const RENDER_QA_SCHEMA_VERSION = "render-qa/1" as const;

export async function renderQa(
  artifact: CompiledArtifact,
  viewports: Viewport[],
  runner?: RendererQaRunner
): Promise<RenderQaReportConcrete> {
  if (!runner) {
    return {
      schemaVersion: RENDER_QA_SCHEMA_VERSION,
      status: "not-run",
      viewports: viewports.map((viewport) => ({ viewport, status: "not-run" })),
    };
  }

  const results = await Promise.all(
    viewports.map(async (viewport) => {
      const status = await runner.run(artifact.playable, viewport);
      return { viewport, status };
    })
  );

  const status = results.some((r) => r.status === "fail")
    ? "fail"
    : results.every((r) => r.status === "pass" || r.status === "skipped")
      ? "pass"
      : "not-run";

  return { schemaVersion: RENDER_QA_SCHEMA_VERSION, status, viewports: results };
}
