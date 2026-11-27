import { z } from "zod";
import { DiagnosticSchema } from "./diagnostic";
import { AnnotationIntentSchema, DirectionLexiconSchema } from "./direction";
import { SpanAnchorSchema } from "./source";

/**
 * Lesson Script：教学脚本。只描述讲什么、顺序、旁白和教学意图；
 * 不包含 Scene、公式副本、视觉能力、布局或交互实现。
 */

export const TeachingInteractionIntentSchema = z.object({
  id: z.string(),
  purpose: z.enum(["reveal", "check-understanding", "guided-practice", "explore", "compare"]),
  learnerAction: z.enum(["tap", "choose", "drag", "input", "observe"]),
  targetRefs: z.array(z.string()),
});
export type TeachingInteractionIntent = z.infer<typeof TeachingInteractionIntentSchema>;

export const LessonBeatSchema = z.object({
  id: z.string(),
  /** 指向 ContentModel.steps[].id。 */
  stepRef: z.string(),
  /** 指向 ContentModel.sections[].id；没有 sections 时缺省。 */
  sectionRef: z.string().optional(),
  heading: z.string().optional(),
  narration: z.object({
    text: z.string(),
    sentences: z.array(z.string()),
    claimRefs: z.array(z.string()),
    semanticRefs: z.array(z.string()),
  }),
  teaching: z.object({
    /** 教学重要程度，不规定画法。 */
    salience: z.enum(["key", "normal"]).optional(),
    /** 教学上需要强调的语义对象。 */
    emphasisRefs: z.array(z.string()),
    /** 教学含义；画法由 Staging 决定。 */
    annotations: z.array(AnnotationIntentSchema).optional(),
    /** 教学回顾锚点；呈现由 Staging 决定。 */
    revisit: z.array(SpanAnchorSchema).optional(),
    /** 这段内容属于可回看的参考内容；呈现方式由 Staging 决定。 */
    reference: z.boolean().optional(),
  }),
  interactionIntents: z.array(TeachingInteractionIntentSchema),
});
export type LessonBeat = z.infer<typeof LessonBeatSchema>;

export const LessonScriptSchema = z.object({
  schemaVersion: z.literal("lesson-script/1"),
  id: z.string(),
  contentModelRef: z.string(),
  beats: z.array(LessonBeatSchema),
  lexicon: DirectionLexiconSchema.optional(),
  omittedSteps: z.array(z.object({ stepRef: z.string(), reason: z.string() })).optional(),
  diagnostics: z.array(DiagnosticSchema),
});
export type LessonScript = z.infer<typeof LessonScriptSchema>;
