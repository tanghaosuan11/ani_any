import type { ArtifactEnvelope, ArtifactRef } from "@aniany/contracts";
import type { ArtifactGraph, RunSummary } from "@aniany/debug-contracts";
import type { ArtifactSource } from "@aniany/debug-contracts";
import { join } from "node:path";
import { buildGraph } from "@aniany/debug-core";
import { DebugSource } from "../../lib/debug/source";

export const FIXTURES_DIR = join(process.cwd(), "tests", "fixtures", "runs");

/**
 * 冻结 fixture 来源：只读。fixture 只落模型阶段产物，确定性阶段按当前代码现算，
 * 与 regression-runs 测试同一条路径（DebugSource 的 baseDir 指向 fixtures）。
 */
export class FixtureSource implements ArtifactSource {
  readonly id = "fixture";
  readonly kind = "fixture" as const;
  readonly debug: DebugSource;

  constructor(baseDir: string = FIXTURES_DIR) {
    this.debug = new DebugSource(baseDir);
  }

  listRuns(): Promise<RunSummary[]> {
    return this.debug.list();
  }

  async graph(runId: string): Promise<ArtifactGraph> {
    const detail = await this.debug.open(runId);
    return buildGraph({ runId, status: detail.manifest.status, stageRuns: detail.manifest.stageRuns });
  }

  read(runId: string, ref: ArtifactRef): Promise<ArtifactEnvelope<unknown>> {
    return this.debug.read(runId, ref);
  }

  playable(runId: string): Promise<string | undefined> {
    return this.debug.playable(runId);
  }
}
