import { z } from "zod";
import { DiagnosticSchema } from "./diagnostic";

/** source 阶段：资产规范化（纯函数）+ 识图（model）。输入 RunRequest，输出 SourceBundle。 */

/** 用户资产：外部引用，不存 base64。 */
export const UserAssetSchema = z.object({
  id: z.string(),
  /** 外部内容引用（URL / 对象存储 key），不是 base64。 */
  ref: z.string(),
  mime: z.string().optional(),
});
export type UserAsset = z.infer<typeof UserAssetSchema>;

/** source 的能力端口：把外部引用解析成字节；实现由宿主注入。 */
export interface ResolvedAsset {
  data: Uint8Array;
  mime: string;
  width: number;
  height: number;
  byteSize: number;
}

export interface AssetSource {
  resolve(ref: string): Promise<ResolvedAsset>;
}

/** 受众信息（v1 只保留 level，language/locale 见 D7）。 */
export const AudienceSchema = z.object({
  language: z.string().optional(),
  locale: z.string().optional(),
  level: z.string().optional(),
});

export const RunModeSchema = z.enum(["answer", "explain", "solve", "summarize", "lesson"]);
export type RunMode = z.infer<typeof RunModeSchema>;

export const PresentationSchema = z.enum(["text", "visual", "mixed", "auto"]);
export type Presentation = z.infer<typeof PresentationSchema>;

export const DocumentInputSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  /** 本轮只接收正文；PDF / EPUB 在 ingest 层转换后进来。 */
  text: z.string().min(1),
  format: z.enum(["text", "markdown"]),
});
export type DocumentInput = z.infer<typeof DocumentInputSchema>;

export const RunRequestSchema = z.object({
  question: z.string().optional(),
  document: DocumentInputSchema.optional(),
  mode: RunModeSchema.optional(),
  presentation: PresentationSchema.optional(),
  language: z.string(),
  locale: z.string().optional(),
  audience: AudienceSchema.optional(),
  assets: z.array(UserAssetSchema).optional(),
});
export type RunRequest = z.infer<typeof RunRequestSchema>;

export const SourceAssetSchema = z.object({
  id: z.string(),
  contentHash: z.string(),
  mime: z.enum(["image/png", "image/jpeg", "image/webp"]),
  width: z.number(),
  height: z.number(),
  byteSize: z.number(),
  storageKey: z.string(),
  normalizationProfile: z.string(),
  provenance: z.string().optional(),
});
export type SourceAsset = z.infer<typeof SourceAssetSchema>;

/** 识图结果。v1：只描述，不解题。 */
export const SourceReadingSchema = z.object({
  schemaVersion: z.literal("source-reading/1"),
  id: z.string(),
  assetRef: z.string().optional(),
  textBlocks: z.array(
    z.object({
      text: z.string(),
      confidence: z.enum(["high", "medium", "low"]),
    })
  ),
  figures: z.array(z.object({ description: z.string() })),
  uncertainties: z.array(
    z.object({
      note: z.string(),
      severity: z.enum(["info", "warning", "blocking"]),
    })
  ),
  modelProvenance: z.object({
    provider: z.string(),
    model: z.string(),
    promptVersion: z.string(),
    imageHash: z.string(),
  }),
});
export type SourceReading = z.infer<typeof SourceReadingSchema>;

/** 原文片段：题干 / 分句 / 选项各一段，带稳定 id；start/end 是 origin 的 UTF-16 下标。 */
export const SourceSpanSchema = z.object({
  id: z.string(),
  kind: z.enum(["stem", "sentence", "option"]),
  /** 选项标签（A / B / …），仅 option。 */
  label: z.string().optional(),
  text: z.string(),
  /** 来源文本：用户问题、某份识图结果的文本块，或文档段落。 */
  origin: z.object({
    kind: z.enum(["question", "reading", "document"]),
    readingRef: z.string().optional(),
    blockIndex: z.number().optional(),
    documentRef: z.string().optional(),
    chapterRef: z.string().optional(),
    sectionRef: z.string().optional(),
    blockRef: z.string().optional(),
  }),
  start: z.number(),
  end: z.number(),
});
export type SourceSpan = z.infer<typeof SourceSpanSchema>;

/** 锚点：原文片段内的字符区间（相对片段 text，end 不含）。exact=false 表示没找到引用原话、锚定整段。 */
export const SpanAnchorSchema = z.object({
  spanId: z.string(),
  start: z.number(),
  end: z.number(),
  exact: z.boolean(),
});
export type SpanAnchor = z.infer<typeof SpanAnchorSchema>;

export const SourceBundleSchema = z.object({
  id: z.string(),
  request: RunRequestSchema,
  assets: z.array(SourceAssetSchema),
  readings: z.array(SourceReadingSchema),
  /** 原文片段（旧产物缺省，下游按「无可引用原文」降级）。 */
  spans: z.array(SourceSpanSchema).optional(),
  diagnostics: z.array(DiagnosticSchema),
});
export type SourceBundle = z.infer<typeof SourceBundleSchema>;
