import { z } from "zod";
import { DiagnosticSchema } from "./diagnostic";
import { RelationKindSchema } from "./knowledge";
import { PatternIdSchema } from "./pattern";
import { SpanAnchorSchema } from "./source";

/**
 * 阶段：direction：讲解顺序 + 视觉意图 + 交互意图。
 *
 * D3：合并为一个 DirectionPlan；InteractionPlan 是其子合同，不单独成阶段。
 * Director 只认 Capability id，不认组件名、坐标、slot、DSL。
 */

/**
 * 标注意图：在讲解材料的某处做标记，以及这个标记表达什么。
 * 只说含义（错误 / 正确 / 关键条件 / 陷阱 / 最终答案），不说画法：框、下划线、颜色由 composition 决定。
 */
export const AnnotationIntentSchema = z.object({
  /** 标注位置：讲解材料块内的字符区间（与 Step.refs 同源）。 */
  anchor: SpanAnchorSchema,
  /** error / correct / key / trap：逐项评判的结论性质；answer：该处是最终答案（如判为正确的选项，锚点为整块）。 */
  meaning: z.enum(["error", "correct", "key", "trap", "answer"]),
});
export type AnnotationIntent = z.infer<typeof AnnotationIntentSchema>;

export const ScenePlanSchema = z.object({
  id: z.string(),
  role: z.enum(["introduce", "develop", "compare", "verify", "summarize"]),
  beats: z.array(z.lazy(() => BeatPlanSchema)),
});
export type ScenePlan = z.infer<typeof ScenePlanSchema>;

export const BeatPlanSchema = z.object({
  id: z.string(),
  /** 指向 ContentModel 的 step。 */
  contentStepRef: z.string(),
  /** 该 beat 对应的公式（latex），供 composition 用公式组件渲染；非公式 beat 缺省。 */
  formula: z.string().optional(),
  /** 符号变换（term 对应关系），供 composition 透传给 compile 生成 term 级 morph。 */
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
  /** 语义引用：state / claim / relation。 */
  semanticRefs: z.array(z.string()),
  /** 所属步骤的标题（措辞由导演按讲解语言给出，如「选项 A」「知识关系」）；供标题带 / 卡片标题使用。 */
  heading: z.string().optional(),
  visual: z.object({
    requiredCapabilities: z.array(z.string()),
    preferredCapabilities: z.array(z.string()),
    emphasisRefs: z.array(z.string()),
    /**
     * 这一拍的画面主体：material = 讲解材料（原题，靠标注 / 回顾表达，不另出讲解内容）；
     * content = 讲解内容（缺省）。不规定呈现形式。
     */
    focus: z.enum(["material", "content"]).optional(),
    /** 这一拍的重要程度：key = 结论 / 关键结果（下游呈现得更醒目）；缺省 normal。只表达语义，不规定字号颜色。 */
    salience: z.enum(["key", "normal"]).optional(),
    /** 本 beat 在讲解材料上的标注意图；只出现在步骤的第一个 beat。 */
    annotations: z.array(AnnotationIntentSchema).optional(),
    /** 本 beat 讲的是可回看的参考内容（如知识点）：讲时突出呈现，讲完收起，之后可随时调出。不规定呈现形式。 */
    reference: z.boolean().optional(),
    /** 本 beat 回顾的位置（复盘）：此前已标注过的锚点，再强调一遍，不重新标注；只出现在步骤的第一个 beat。 */
    revisit: z.array(SpanAnchorSchema).optional(),
  }),
  narration: z.object({
    text: z.string(),
    /** 分句后的字幕句序列（「一句一句显示」的呈现单元，也是 TTS 的朗读单元）。 */
    sentences: z.array(z.string()),
    claimRefs: z.array(z.string()),
    semanticRefs: z.array(z.string()),
  }),
  interactionIntents: z.array(z.lazy(() => InteractionIntentSchema)),
});
export type BeatPlan = z.infer<typeof BeatPlanSchema>;

export const InteractionIntentSchema = z.object({
  id: z.string(),
  beatRef: z.string(),
  purpose: z.enum(["reveal", "check-understanding", "guided-practice", "explore", "compare"]),
  learnerAction: z.enum(["tap", "choose", "drag", "input", "observe"]),
  targetRefs: z.array(z.string()),
  requiredCapabilities: z.array(z.string()),
});
export type InteractionIntent = z.infer<typeof InteractionIntentSchema>;

/**
 * InteractionPlan 子合同。由 direction 输出，不单独成阶段。
 * bindings 是语义槽位，不是 nodeId。
 */
export const InteractionPlanSchema = z.object({
  id: z.string(),
  intentRef: z.string(),
  pattern: PatternIdSchema,
  capabilityRef: z.string(),
  bindings: z.record(z.string(), z.string()),
  variables: z
    .array(
      z.object({
        id: z.string(),
        min: z.number(),
        max: z.number(),
        step: z.number().optional(),
      })
    )
    .optional(),
  effects: z.array(z.enum(["select", "reveal", "hide", "pulse", "seek", "set", "add"])),
});
export type InteractionPlan = z.infer<typeof InteractionPlanSchema>;

/**
 * 全课共用的措辞（按讲解语言，由导演给出）：组件里不写任何自然语言，需要的词从这里经 composition 原样传下。
 * relationKinds：本课出现过的关系类型 → 词（如 causes → 「导致」）；没有词的类型不出现。
 */
export const DirectionLexiconSchema = z.object({
  relationKinds: z.partialRecord(RelationKindSchema, z.string()).optional(),
});
export type DirectionLexicon = z.infer<typeof DirectionLexiconSchema>;

export const DirectionPlanSchema = z.object({
  schemaVersion: z.literal("direction-plan/1"),
  id: z.string(),
  contentModelRef: z.string(),
  scenes: z.array(ScenePlanSchema),
  lexicon: DirectionLexiconSchema.optional(),
  /**
   * 导演按策略故意不讲的内容步骤（如 policy.introduceKnowledge = false 时的知识点步骤）。
   * 下游检查据此区分「故意不讲」与「漏讲」；reason 为机器可读的原因码。
   */
  omittedSteps: z.array(z.object({ stepRef: z.string(), reason: z.string() })).optional(),
  diagnostics: z.array(DiagnosticSchema),
});
export type DirectionPlan = z.infer<typeof DirectionPlanSchema>;
