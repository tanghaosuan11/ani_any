import { z } from "zod";
import { DiagnosticSchema, type Diagnostic } from "./diagnostic";

/**
 * 对某个上游 Artifact 的显式引用。
 *
 * 跨阶段只通过 ArtifactRef 引用上游，禁止按 storageKey 直接读文件。
 */
export const ArtifactRefSchema = z.object({
  kind: z.string(),
  schemaVersion: z.string(),
  contentHash: z.string(),
  storageKey: z.string(),
  producerStageId: z.string(),
});
export type ArtifactRef = z.infer<typeof ArtifactRefSchema>;

/** Artifact 生产者元信息，用于 provenance / audit / replay。 */
export const ProducerSchema = z.object({
  stageId: z.string(),
  contractVersion: z.string(),
  implementationVersion: z.string(),
  runId: z.string(),
  stageRunId: z.string(),
});
export type Producer = z.infer<typeof ProducerSchema>;

/**
 * 所有跨阶段产物统一包一层。
 *
 * 规则：
 * - Artifact 不可变，下游只读；
 * - contentHash 只覆盖 payload（内容寻址），不含时间戳 / 审计字段；
 * - 图片 / 字体 / 公式等大对象存 AssetStore，Artifact 只放 assetId + contentHash。
 */
export interface ArtifactEnvelope<T> {
  kind: string;
  schemaVersion: string;
  producer: Producer;
  inputRefs: ArtifactRef[];
  payload: T;
  diagnostics: Diagnostic[];
}

/**
 * 由 payload Schema 派生 ArtifactEnvelope 的校验 Schema。
 * 因为 envelope 是泛型（payload 类型未知），无法用单个非泛型 zod schema 表达。
 */
export function artifactEnvelopeSchema<T extends z.ZodTypeAny>(payloadSchema: T) {
  return z.object({
    kind: z.string(),
    schemaVersion: z.string(),
    producer: ProducerSchema,
    inputRefs: z.array(ArtifactRefSchema),
    payload: payloadSchema,
    diagnostics: z.array(DiagnosticSchema),
  });
}

/** 根据 payload Schema 类型推导 envelope 类型。 */
export type EnvelopeOf<T extends z.ZodTypeAny> = z.infer<
  ReturnType<typeof artifactEnvelopeSchema<T>>
>;
