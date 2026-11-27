import { z } from "zod";
import {
  AnswerDocumentSchema,
  KnowledgePackSchema,
  SourceBundleSchema,
  type AnswerDocument,
  type KnowledgePack,
  type SourceBundle,
} from "@aniany/contracts";
import { contentHash } from "@aniany/contracts/hash";
import type { PipelineStage } from "@aniany/contracts";

export interface AnswerInput {
  knowledge: KnowledgePack;
  /** 可选：有 source 时把 evidenceRefs 解析成可读引用。 */
  source?: SourceBundle;
}

/** 把已理解的事实格式化成文本回答；不重新理解、不重新生成事实。 */
export function defineAnswerStage(): PipelineStage<AnswerInput, AnswerDocument, Record<string, never>> {
  return {
    id: "answer",
    kind: "pure",
    contractVersion: "2",
    implementationVersion: "2",
    dependencies: [
      { stageId: "knowledge", artifactKind: "knowledge-pack", schemaVersion: "knowledge-pack/1" },
      { stageId: "source", artifactKind: "source-bundle", schemaVersion: "source-bundle/1", optional: true },
    ],
    input: z.object({ knowledge: KnowledgePackSchema, source: SourceBundleSchema.optional() }),
    output: AnswerDocumentSchema,
    capabilities: {},
    cache: { mode: "content", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "answer",
    artifactSchemaVersion: "answer/1",
    bind: (ports) => ({
      knowledge: ports.deps["knowledge"] as KnowledgePack,
      source: ports.deps["source"] as SourceBundle | undefined,
    }),

    async execute(_ctx, input) {
      const { knowledge, source } = input;
      const blocks: AnswerDocument["blocks"] = [];
      const conclusion = knowledge.conclusion;

      if (conclusion?.answer) blocks.push({ type: "paragraph", text: conclusion.answer });
      if (conclusion?.explanation && conclusion.explanation.length > 0) {
        blocks.push({ type: "list", items: conclusion.explanation });
      }
      if (blocks.length === 0 && knowledge.claims.length > 0) {
        blocks.push({ type: "list", items: knowledge.claims.map((claim) => claim.text) });
      }
      if (blocks.length === 0) {
        blocks.push({ type: "paragraph", text: "当前输入没有形成可回答的内容。", });
      }

      const spanById = new Map((source?.spans ?? []).map((span) => [span.id, span]));
      const documentTitle = source?.request.document?.title;
      const citations = [...new Set(knowledge.claims.flatMap((claim) => claim.evidenceRefs))].map((sourceRef) => {
        const span = spanById.get(sourceRef);
        if (!span) return { sourceRef };
        return {
          sourceRef,
          ...(span.label ? { label: span.label } : {}),
          quote: span.text,
          ...(span.origin.documentRef ? { documentRef: span.origin.documentRef } : {}),
          ...(documentTitle ? { documentTitle } : {}),
          start: span.start,
          end: span.end,
        };
      });

      return {
        status: "succeeded",
        output: {
          schemaVersion: "answer/1",
          id: `ans-${contentHash(knowledge).slice(0, 10)}`,
          blocks,
          citations,
          ...(conclusion?.confidence ? { confidence: conclusion.confidence } : {}),
          ...(knowledge.uncertainties.length > 0
            ? {
                diagnostics: knowledge.uncertainties.map((uncertainty) => ({
                  code: "ANSWER_UNCERTAINTY",
                  severity: uncertainty.severity === "blocking" ? ("warning" as const) : uncertainty.severity,
                  message: uncertainty.note,
                  targetRef: uncertainty.id,
                })),
              }
            : {}),
        },
        diagnostics: [],
      };
    },
  };
}
