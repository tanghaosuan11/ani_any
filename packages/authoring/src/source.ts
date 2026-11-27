import {
  RunRequestSchema,
  SourceBundleSchema,
  type AssetSource,
  type Diagnostic,
  type ResolvedAsset,
  type RunRequest,
  type SourceAsset,
  type SourceBundle,
  type SourceReading,
  type UserAsset,
} from "@aniany/contracts";
import { modelFailure, definePrompt, type VisionModel } from "@aniany/models";
import { contentHash } from "@aniany/contracts/hash";
import type { PipelineStage } from "@aniany/contracts";
import { repairSuffix } from "./model-call";
import { segmentDocument } from "./segment-document";
import { segmentSource } from "./segment";

/**
 * source 阶段：资产规范化（pure）+ 识图（model）。
 *
 * 能力：vision（识图，可选）；assetSource（解析 UserAsset.ref → 字节，可选）。
 * 失败：INPUT_INVALID（不可重试）、SOURCE_PARSE_FAILED（不可重试）、MODEL_TRANSIENT（可重试）。
 */

export interface SourceCapabilities {
  vision?: VisionModel;
  assetSource?: AssetSource;
}

function shortId(prefix: string, ...parts: unknown[]): string {
  return `${prefix}-${contentHash(parts).slice(0, 10)}`;
}

function sourceFailure(code: string, message: string, retryable: boolean) {
  return { code, message, retryable };
}

export function defineSourceStage(capabilities: SourceCapabilities = {}): PipelineStage<RunRequest, SourceBundle, SourceCapabilities> {
  const { vision, assetSource } = capabilities;

  return {
    id: "source",
    kind: "model",
    contractVersion: "1",
    implementationVersion: "3",
    dependencies: [],
    input: RunRequestSchema,
    output: SourceBundleSchema,
    capabilities,
    cache: { mode: "seeded", keyParts: [] },
    failure: { retryableCodes: ["MODEL_TRANSIENT"], maxAttempts: 2, repair: "bounded" },
    artifactKind: "source-bundle",
    artifactSchemaVersion: "source-bundle/1",
    cacheExtras: vision
      ? () => ({ provider: vision.id, model: vision.model, promptVersion: READ_PROMPT.version })
      : undefined,
    bind: (ports) => ports.seed as RunRequest,

    async execute(ctx, request) {
      const diagnostics: Diagnostic[] = [];
      const assets: SourceAsset[] = [];
      const readings: SourceReading[] = [];

      if (!request.language) {
        return { status: "failed", failure: sourceFailure("INPUT_INVALID", "缺少 language", false) };
      }
      if (!request.question?.trim() && !request.document?.text.trim()) {
        return { status: "failed", failure: sourceFailure("INPUT_INVALID", "缺少 question 或 document", false) };
      }

      for (const userAsset of request.assets ?? []) {
        const result = await normalizeAsset(userAsset, assetSource);
        if ("failure" in result) {
          return { status: "failed", failure: result.failure };
        }
        const asset = result.asset;
        assets.push(asset);

        if (vision) {
          const readResult = await readWithVision(userAsset, asset, vision, ctx?.signal, ctx?.repair);
          if (readResult.outcome === "failed") {
            return { status: "failed", failure: readResult.failure };
          }
          readings.push(readResult.reading);
        } else {
          diagnostics.push({
            code: "INPUT_INVALID",
            severity: "warning",
            message: `图片 ${userAsset.id} 未提供识图能力，跳过识图`,
          });
        }
      }

      // 原文片段：问题文字与每份识图结果（文本块按行拼接）各自确定性切分，供下游引用。
      const spans = [
        ...(request.question ? segmentSource(request.question, { kind: "question" }) : []),
        ...(request.document ? segmentDocument(request.document.text, request.document.id) : []),
        ...readings.flatMap((reading) =>
          segmentSource(
            reading.textBlocks.map((block) => block.text).join("\n"),
            { kind: "reading", readingRef: reading.id },
            `${reading.id}-`
          )
        ),
      ];

      return {
        status: "succeeded",
        output: {
          id: shortId("src", request.question ?? "", request.document ?? null, request.assets ?? []),
          request,
          assets,
          readings,
          spans,
          diagnostics,
        },
        diagnostics: [],
      };
    },
  };
}

async function normalizeAsset(
  userAsset: UserAsset,
  assetSource?: AssetSource
): Promise<{ asset: SourceAsset } | { failure: ReturnType<typeof sourceFailure> }> {
  if (!assetSource) {
    return { failure: sourceFailure("SOURCE_PARSE_FAILED", `无法解析资产 ${userAsset.id}：未注入 assetSource`, false) };
  }
  try {
    const resolved = await assetSource.resolve(userAsset.ref);
    return {
      asset: {
        id: userAsset.id,
        contentHash: contentHash(resolved.data),
        mime: (resolved.mime as SourceAsset["mime"]) ?? "image/png",
        width: resolved.width,
        height: resolved.height,
        byteSize: resolved.byteSize,
        storageKey: `asset/${userAsset.id}`,
        normalizationProfile: "default/1",
        provenance: userAsset.ref,
      },
    };
  } catch (err) {
    return { failure: sourceFailure("SOURCE_PARSE_FAILED", `解析资产失败：${err instanceof Error ? err.message : String(err)}`, false) };
  }
}

const READ_PROMPT = definePrompt("source.read", "", "读取图中文字与图形，只描述不解题。");

async function readWithVision(
  userAsset: UserAsset,
  asset: SourceAsset,
  vision: VisionModel,
  signal?: AbortSignal,
  repair?: { failure: { message: string } }
): Promise<
  | { outcome: "ok"; reading: SourceReading }
  | { outcome: "failed"; failure: ReturnType<typeof sourceFailure> }
> {
  const prompt = READ_PROMPT.render({});
  const user = repair === undefined ? prompt.user : `${prompt.user}${repairSuffix(repair.failure)}`;
  try {
    const result = await vision.read({
      image: { url: userAsset.ref },
      prompt: user,
      ...(signal ? { signal } : {}),
    });
    const textBlocks = typeof result.parsed === "string" ? [{ text: result.parsed, confidence: "medium" as const }] : [];
    return {
      outcome: "ok",
      reading: {
        schemaVersion: "source-reading/1",
        id: `reading-${asset.id}`,
        assetRef: asset.id,
        textBlocks,
        figures: [],
        uncertainties: [],
        modelProvenance: {
          provider: vision.id,
          model: vision.model,
          promptVersion: READ_PROMPT.version,
          imageHash: asset.contentHash,
        },
      },
    };
  } catch (err) {
    const failure = modelFailure(err);
    return { outcome: "failed", failure: sourceFailure(failure.code, failure.message, failure.retryable) };
  }
}
