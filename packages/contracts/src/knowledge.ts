import { z } from "zod";
import { KnowledgeGeometrySchema } from "./geometry";
import { KnowledgePlotSchema } from "./plot";

/**
 * 阶段：knowledge：概念 / claim / 关系 / 不确定性 + 问题意图。
 *
 * D4 事实性策略：生成但显式标记 unverified / uncertain，
 * Director 不得把不确定写成确定事实。
 */

/** 结构化版式意图：用户明确要求表格 / 对比 / 时间轴时由 knowledge 给出。 */
export const LayoutKindSchema = z.enum(["table", "compare", "timeline"]);
export type LayoutKind = z.infer<typeof LayoutKindSchema>;

/** 主张（Claim）。D4：verification 区分 verified / unverified / conflicting / assumption。 */
export const ClaimSchema = z.object({
  id: z.string(),
  text: z.string(),
  /** 证据引用：文本片段 / 图片区域 / 来源。 */
  evidenceRefs: z.array(z.string()),
  confidence: z.enum(["high", "medium", "low"]),
  verification: z.enum(["verified", "unverified", "conflicting", "assumption"]),
  modality: z.enum(["text", "image", "computed"]),
});
export type Claim = z.infer<typeof ClaimSchema>;

/** 概念（knowledge 领域对象）。字段取值在 knowledge 阶段实现中细化。 */
export const ConceptSchema = z.object({
  id: z.string(),
  term: z.string(),
  definition: z.string().optional(),
  aliases: z.array(z.string()).optional(),
});
export type Concept = z.infer<typeof ConceptSchema>;

/**
 * 关系类型（封闭枚举）：因果 / 转化 / 先后 / 包含 / 依赖 / 对比，归不进去的为 other。
 * 下游按类型出样式与措辞，不读自由字符串。
 */
export const RELATION_KINDS = ["causes", "transforms", "sequence", "contains", "depends", "contrasts", "other"] as const;
export const RelationKindSchema = z.enum(RELATION_KINDS);
export type RelationKind = z.infer<typeof RelationKindSchema>;

/** 任意字符串 → 关系类型；不在枚举里的（旧产物的自由字符串）一律 other，不猜同义词。 */
export function toRelationKind(kind: string | undefined): RelationKind {
  return (RELATION_KINDS as readonly string[]).includes(kind ?? "") ? (kind as RelationKind) : "other";
}

/** 概念/主张之间的关系。新产物的 kind 取 RelationKind；旧产物可能是自由字符串，由 content-model 归一化。 */
export const RelationSchema = z.object({
  id: z.string(),
  kind: z.string(),
  fromRef: z.string(),
  toRef: z.string(),
});
export type Relation = z.infer<typeof RelationSchema>;

/** 不确定性（knowledge 层）。 */
export const KnowledgeUncertaintySchema = z.object({
  id: z.string(),
  note: z.string(),
  severity: z.enum(["info", "warning", "blocking"]),
});
export type KnowledgeUncertainty = z.infer<typeof KnowledgeUncertaintySchema>;

export const ProblemFrameSchema = z.object({
  intent: z.enum(["solve", "explain", "why", "how-to", "compare", "summarize", "critique"]),
  domainPackId: z.string().optional(),
  contentKind: z.enum(["computed", "narrative", "procedural", "comparative"]),
  audience: z.object({
    language: z.string(),
    level: z.string().optional(),
  }),
  depth: z.enum(["brief", "standard", "deep"]),
  /**
   * @deprecated 能力 id 由 direction 按能力快照 + 领域策略决定，不读这里；knowledge 固定写空数组。
   * 保留字段只为兼容旧产物（旧记录里可能是 LLM 编造的 id）。
   */
  requiredCapabilities: z.array(z.string()),
});
export type ProblemFrame = z.infer<typeof ProblemFrameSchema>;

/** 模型调用溯源（provenance + audit）：哪个模型 + 哪个 prompt 版本 + 什么输入产出。 */
export const ModelProvenanceSchema = z.object({
  provider: z.string(),
  model: z.string(),
  promptVersion: z.string(),
  /** 可选：生成 explanationUnits 时使用的实验 prompt。 */
  explanationUnitsPromptVersion: z.string().optional(),
  inputHash: z.string().optional(),
});
export type ModelProvenance = z.infer<typeof ModelProvenanceSchema>;

/** 讲解单元角色：只作内容观察/组织提示，不进入 Direction。 */
export const ExplanationRoleSchema = z.enum([
  "definition",
  "mechanism",
  "example",
  "evidence",
  "counterexample",
  "conclusion",
]);
export type ExplanationRole = z.infer<typeof ExplanationRoleSchema>;

/** 有序讲解单元：Knowledge 的可选内容组织，不属于 Direction/Composition。 */
export const ExplanationUnitSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  claimRefs: z.array(z.string()).default([]),
  relationRefs: z.array(z.string()).default([]),
  role: ExplanationRoleSchema.optional(),
});
export type ExplanationUnit = z.infer<typeof ExplanationUnitSchema>;

/** 知识阶段给出的可教学结论：用于选择题/判断/计算/简答。 */
export const KnowledgeConclusionSchema = z.object({
  /** 最终答案；选择题只写选项字母 + 结论，不复述题目。 */
  answer: z.string(),
  /** 逐步理由（优先给依据 / 推导，不重复题干）。 */
  explanation: z.array(z.string()).optional(),
  /**
   * 与 explanation 一一对应：第 i 项是第 i 条理由所依据的主张 id（没有就为空数组）。可选；长度不一致时只用对得上的部分。
   */
  explanationClaimRefs: z.array(z.array(z.string())).optional(),
  confidence: z.enum(["high", "medium", "low"]).optional(),
  /** 多个可分别作答的量（方程组的 x / y、分别求两个量）；没有多个量时省略。 */
  parts: z
    .array(z.object({ label: z.string().optional(), answer: z.string().min(1) }))
    .optional(),
});
export type KnowledgeConclusion = z.infer<typeof KnowledgeConclusionSchema>;

/** 通用答案合同（KnowledgePack / ContentModel 共用）。 */
export const AnswerSchema = KnowledgeConclusionSchema;
export type Answer = KnowledgeConclusion;

/**
 * 针对原文片段的评判（选择题逐项对错、题干关键条件等）。
 * spanId 指向 SourceBundle.spans；quote 是摘自该片段的关键原话，由下游换算成锚点。
 */
export const AssessmentSchema = z.object({
  spanId: z.string(),
  verdict: z.enum(["correct", "incorrect", "key", "trap"]),
  quote: z.string().optional(),
  reason: z.string(),
});
export type Assessment = z.infer<typeof AssessmentSchema>;

export const KnowledgePackSchema = z.object({
  id: z.string(),
  concepts: z.array(ConceptSchema),
  claims: z.array(ClaimSchema),
  relations: z.array(RelationSchema),
  uncertainties: z.array(KnowledgeUncertaintySchema),
  frame: ProblemFrameSchema,
  conclusion: KnowledgeConclusionSchema.optional(),
  /**
   * @deprecated 新产物不再由 knowledge 输出：版式是用户请求事实，由 content-model 从问题推断。
   * 保留仅为兼容旧 knowledge-pack；content-model 仍会原样透传。
   */
  layout: LayoutKindSchema.optional(),
  /** 可选：有序讲解单元；缺省时下游沿用 conclusion.explanation。 */
  explanationUnits: z.array(ExplanationUnitSchema).optional(),
  /** 针对原文片段的评判（有可引用原文时给出）。 */
  assessments: z.array(AssessmentSchema).optional(),
  /**
   * 坐标类画面的事实（里程碑 1 只有数轴）：只给区间 / 点 / 可选范围，
   * 不给坐标或画法。attach 是粗粒度挂载点，content-model 生成步骤后再绑定 stepRef。
   */
  plots: z.array(KnowledgePlotSchema).optional(),
  /** 几何图形事实：点 / 线段 / 多边形 / 圆；content-model 生成步骤后再绑定 stepRef。 */
  geometry: z.array(KnowledgeGeometrySchema).optional(),
  modelProvenance: ModelProvenanceSchema,
});
export type KnowledgePack = z.infer<typeof KnowledgePackSchema>;
