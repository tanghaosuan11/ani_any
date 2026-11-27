import { z } from "zod";
import {
  CompiledArtifactSchema,
  SceneDocumentSchema,
  type CompileSettings,
  type CompiledArtifact,
  type SceneDocument,
  type SceneRepresentation,
} from "@aniany/contracts";
import { compileDocument } from "@aniany/engine";
import type { PipelineStage } from "@aniany/contracts";

export interface CompileInput {
  document: SceneDocument;
  settings: CompileSettings;
  representationRef: string;
}

export interface CompileCapabilities {
  settings: CompileSettings;
  /** 产出 SceneRepresentation 的上游阶段；缺省 composition，Scene Staging v2 用 staging。 */
  representationStageId?: string;
}

export function defineCompileStage(capabilities: CompileCapabilities): PipelineStage<CompileInput, CompiledArtifact, CompileCapabilities> {
  const { settings } = capabilities;
  const representationStageId = capabilities.representationStageId ?? "composition";

  return {
    id: "compile",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "3",
    dependencies: [{ stageId: representationStageId, artifactKind: "scene-representation", schemaVersion: "scene-representation/2" }],
    input: z.object({ document: SceneDocumentSchema, settings: z.custom<CompileSettings>(), representationRef: z.string() }),
    output: CompiledArtifactSchema,
    capabilities,
    cache: { mode: "content", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "compiled-artifact",
    artifactSchemaVersion: "compiled-artifact/3",
    bind: (ports) => {
      const repr = ports.deps[representationStageId] as SceneRepresentation;
      return { document: repr.document, settings, representationRef: repr.id };
    },

    async execute(_ctx, input) {
      const artifact = compileDocument(input.document, input.settings);
      return { status: "succeeded", output: artifact, diagnostics: [] };
    },
  };
}
