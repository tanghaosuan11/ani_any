import type { AnnotationIntent, ContentModel, SceneRole, Step } from "@aniany/contracts";
import type { DirectionMessages } from "./direction-messages";
import { annotationsOf, answerAnnotationsOf } from "./direction-expression";
import { classifyStep, mentionedEntities, splitStep } from "./direction-narrative";
import type { ResolvedDirectionPolicy } from "./direction-policy";
import { conceptLessons, headingOf, matchText, narrationOf, sectionResults } from "./direction-wording";

/** Lesson Script 与旧 Direction 共用的教学草稿：标题、角色、旁白拆分、标注与材料意图。 */
export interface TeachingDraft {
  heading?: string;
  role: SceneRole;
  involved: string[];
  recap: Array<{ latex: string; say: string }>;
  lessons: Array<{ id: string; text: string }>;
  texts: string[];
  emphases?: string[][];
  annotations: AnnotationIntent[];
  reference: boolean;
  onMaterial: boolean;
}

export function teachingDraftOf(
  step: Step,
  contentModel: ContentModel,
  policy: ResolvedDirectionPolicy,
  messages: DirectionMessages,
  reasonIndex: number
): TeachingDraft {
  const sectionTitles = new Map((contentModel.sections ?? []).map((section) => [section.id, section.title]));
  const heading =
    headingOf(step, step.kind === "reason" ? reasonIndex : 0, messages) ??
    (step.section ? sectionTitles.get(step.section) : undefined);
  const spoken = narrationOf(step, messages, contentModel, policy.limits.maxKnowledgeConcepts);
  const text = matchText(step, heading, spoken);
  const role = classifyStep(step, policy, text);
  const involved = mentionedEntities(matchText(step, step.title, spoken), contentModel.entities);
  const recap = step.kind === "conclusion" ? sectionResults(contentModel) : [];
  const lessons = step.kind === "knowledge" ? conceptLessons(step, contentModel, messages, policy.limits.maxKnowledgeConcepts) : [];
  const texts =
    recap.length > 0
      ? recap.map((item, index) => (index === 0 ? messages.recap(item.say) : item.say))
      : lessons.length > 0
        ? [spoken, ...lessons.map((lesson) => lesson.text)]
        : splitStep(step, policy, spoken, heading, text);
  const emphases = lessons.length > 0 ? [[], ...lessons.map((lesson) => [lesson.id])] : undefined;
  const annotations = [...annotationsOf(step, contentModel), ...answerAnnotationsOf(step, contentModel)];
  return {
    ...(heading ? { heading } : {}),
    role,
    involved,
    recap,
    lessons,
    texts,
    ...(emphases ? { emphases } : {}),
    annotations,
    reference: step.kind === "knowledge",
    onMaterial: step.kind === "given" && Boolean(contentModel.material?.length),
  };
}
