import type { CompiledArtifact, SceneRepresentation } from "@aniany/contracts";
import { defineCompileStage } from "@aniany/workflow";
import { profileFor } from "./profiles";

/** 只读重放 Compile：用给定 SceneRepresentation 跑布局/编译，不写 run。 */

export interface CompileReplayResult {
  ok: boolean;
  artifact?: CompiledArtifact;
  error?: string;
}

export async function replayCompile(representation: SceneRepresentation, domain?: string): Promise<CompileReplayResult> {
  const profile = profileFor(domain ?? "general");
  const stage = defineCompileStage({ settings: profile.compileSettings });
  try {
    const result = await stage.execute(undefined as never, {
      document: representation.document,
      settings: profile.compileSettings,
      representationRef: representation.id,
    });
    if (result.status !== "succeeded") return { ok: false, error: result.failure.code };
    return { ok: true, artifact: result.output };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
