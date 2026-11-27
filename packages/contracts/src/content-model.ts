import { z } from "zod";
import { AnswerSchema, AssessmentSchema, LayoutKindSchema, ProblemFrameSchema, RelationKindSchema } from "./knowledge";
import { GeometryFactSchema } from "./geometry";
import { PlotFactSchema } from "./plot";
import { SpanAnchorSchema } from "./source";

/**
 * 阶段：content-model：计算型或抽取型内容模型。
 *
 * 事实与讲解分离：领域事实属于 ContentModel，讲解顺序/视觉意图属于 DirectionPlan。
 * 有 DomainPack 求解器时是纯函数阶段，否则走 narrative 抽取（model 阶段）。
 *
 * frame（问题意图）在此透传：direction 只依赖 content-model 即可拿到 frame，
 * 无需回头依赖 knowledge（「阶段只见合同」）。
 */

/** 对 SourceBundle / KnowledgePack 中实体的引用。 */
export const EntityRefSchema = z.object({
  id: z.string(),
  kind: z.string().optional(),
  label: z.string().optional(),
  /** 实体说明（如概念定义，来自 knowledge，不额外生成）。 */
  description: z.string().optional(),
});
export type EntityRef = z.infer<typeof EntityRefSchema>;

export const ClaimRefSchema = z.object({
  id: z.string(),
  /** 事实状态；有 knowledge 时透传，供导演决定是否加限定措辞。 */
  verification: z.enum(["verified", "unverified", "conflicting", "assumption"]).optional(),
  confidence: z.enum(["high", "medium", "low"]).optional(),
});
export type ClaimRef = z.infer<typeof ClaimRefSchema>;

/** 关系引用。endpoint 字段可选：内容建模保留关系端点后，视觉层（composition）可据此建关系图。 */
export const RelationRefSchema = z.object({
  id: z.string(),
  kind: RelationKindSchema.optional(),
  fromRef: z.string().optional(),
  toRef: z.string().optional(),
});
export type RelationRef = z.infer<typeof RelationRefSchema>;

/** 求解/讲解步骤。字段取值在 content-model 阶段实现中细化。 */
export const StepSchema = z.object({
  id: z.string(),
  /** 领域求解器给出的事实性步骤名（如「移项」）；其余步骤不填，标题措辞由 direction 按 kind 组织。 */
  title: z.string().optional(),
  description: z.string().optional(),
  /** 结构化公式（latex），供公式组件渲染与符号级动画；非公式步骤缺省。 */
  formula: z.string().optional(),
  /** 符号变换（term 对应关系），供 compile 生成 term 级 morph；非变换步骤缺省。 */
  transform: z
    .object({
      mapping: z.array(
        z.object({
          from: z.string(),
          to: z.string(),
          kind: z.enum(["same", "sign-flip", "combine", "divide", "appear", "vanished"]),
        })
      ),
    })
    .optional(),
  /** 本步讨论的原文位置（锚点，指向 ContentModel.material 的块）；有可引用原文时给出，供标注 / 题板使用。 */
  refs: z.array(SpanAnchorSchema).optional(),
  /**
   * 支撑本步讲解的主张（指向 ContentModel.claims 的 id）。只记能确定的关联（如主张的证据片段就是本步评判的片段），
   * 确定不了就不填，不按文本相似度猜。下游据此做溯源检查（旁白有没有把未核实的主张讲成结论）。
   */
  claimRefs: z.array(z.string()).optional(),
  /** 本步结论性质（正确 / 错误 / 关键 / 陷阱），与 knowledge 的评判一致。 */
  verdict: AssessmentSchema.shape.verdict.optional(),
  /** 本步讨论对象的标签（如选项「B」；结论步骤为答案本身）；措辞由 direction 组织，这里只给事实。 */
  subject: z.string().optional(),
  /**
   * 步骤类别（事实来源）：given = 题目本身（讲解材料，即原题）；assessment = 对原文片段（选项 / 题干条件）的评判；
   * reason = 推理理由；derivation = 推导步骤（领域求解器或 derivation 阶段）；conclusion = 给出最终答案；
   * knowledge = 本题涉及的知识点（概念与关系）。
   */
  kind: z.enum(["given", "assessment", "reason", "derivation", "conclusion", "knowledge"]).optional(),
  /** 本步讨论的概念关系（指向 ContentModel.relations 的 id），如「知识关系」步骤。 */
  relationRefs: z.array(z.string()).optional(),
  /** 本步所属小问（指向 ContentModel.sections 的 id）；解答题推导步骤给出。 */
  section: z.string().optional(),
});
export type Step = z.infer<typeof StepSchema>;

export const TargetRefSchema = z.object({
  id: z.string(),
  description: z.string().optional(),
});
export type TargetRef = z.infer<typeof TargetRefSchema>;

export const AssumptionSchema = z.object({
  id: z.string(),
  text: z.string(),
  severity: z.enum(["info", "warning", "blocking"]).optional(),
});
export type Assumption = z.infer<typeof AssumptionSchema>;

export const ContentUncertaintySchema = z.object({
  id: z.string(),
  note: z.string(),
  severity: z.enum(["info", "warning", "blocking"]),
});
export type ContentUncertainty = z.infer<typeof ContentUncertaintySchema>;

/**
 * 讲解材料的一块：被讲解的原文（题干整段 / 某个选项），按原文顺序排列。
 * id 即原文片段 id；Step.refs 的锚点都换算到这里的块上（字符区间相对块 text）。
 */
export const MaterialBlockSchema = z.object({
  id: z.string(),
  kind: z.enum(["stem", "option"]),
  /** 选项标签（A / B / …），仅 option。 */
  label: z.string().optional(),
  text: z.string(),
});
export type MaterialBlock = z.infer<typeof MaterialBlockSchema>;

/**
 * ContentModel 的领域载荷。
 *
 * 只被对应 DomainPack 的 Composer 读取；Director 通过通用字段
 * （entities / claims / relations / steps）理解内容，不读 domainPayload。
 */
export const DomainPayloadSchema = z.object({
  packId: z.string(),
  packVersion: z.string(),
  payload: z.unknown(),
});
export type DomainPayload = z.infer<typeof DomainPayloadSchema>;

export const ComparisonValueSchema = z.object({
  dimension: z.string().min(1),
  text: z.string().min(1),
  claimRefs: z.array(z.string()).optional(),
});
export type ComparisonValue = z.infer<typeof ComparisonValueSchema>;

export const ComparisonColumnSchema = z.object({
  ref: z.string().min(1),
  label: z.string().min(1),
  values: z.array(ComparisonValueSchema),
});
export type ComparisonColumn = z.infer<typeof ComparisonColumnSchema>;

export const ComparisonTableSchema = z.object({
  dimensions: z.array(z.string().min(1)).min(2),
  columns: z.array(ComparisonColumnSchema).min(2),
});
export type ComparisonTable = z.infer<typeof ComparisonTableSchema>;

/**
 * content-model 阶段输出。
 *
 * 四种 kind 的联合；kind 相关的差异字段（steps / target / domainPayload）暂以可选字段表达，
 * 是否拆成 discriminated union 在 content-model 阶段实现时定。
 */
export const ContentModelSchema = z.object({
  schemaVersion: z.literal("content-model/1"),
  id: z.string(),
  kind: z.enum(["computed", "narrative", "procedural", "comparative"]),
  frame: ProblemFrameSchema,
  sourceRefs: z.array(z.string()),
  entities: z.array(EntityRefSchema),
  claims: z.array(ClaimRefSchema),
  relations: z.array(RelationRefSchema),
  /** 对比课的结构化矩阵：对象 × 维度 → 要点；缺失维度表示该对象没有可用事实。 */
  comparison: ComparisonTableSchema.optional(),
  steps: z.array(StepSchema).optional(),
  /** 题目的小问：解答题按小问推导时给出，Step.section 指向这里。 */
  sections: z.array(z.object({ id: z.string(), title: z.string() })).optional(),
  /** 用户明确要求的结构化版式：table / compare / timeline。 */
  layout: LayoutKindSchema.optional(),
  /** 讲解材料：有可引用原文且逐项讲解时给出，供题板展示与标注定位。 */
  material: z.array(MaterialBlockSchema).optional(),
  /**
   * 坐标类画面的事实：如数轴上的区间；由内容事实给出，刻度/坐标由确定性引擎计算。
   * stepRef 指向 steps；direction 据此给该步骤 visual.plot 能力。
   */
  plots: z.array(PlotFactSchema).optional(),
  /**
   * 几何图事实：点 / 线段 / 多边形 / 圆；stepRef 指向 steps。
   * direction 据此给该步骤 visual.geometry 能力，composition 把形状直接交给 geometry 组件。
   */
  geometry: z.array(GeometryFactSchema).optional(),
  /** 最终答案：选择题选项/公式结果/结论；供答题校验、字幕、交互复用。 */
  answer: AnswerSchema.optional(),
  target: TargetRefSchema.optional(),
  assumptions: z.array(AssumptionSchema),
  uncertainties: z.array(ContentUncertaintySchema),
  domainPayload: DomainPayloadSchema.optional(),
});
export type ContentModel = z.infer<typeof ContentModelSchema>;
