import type { DirectionPlan, LessonScript } from "@aniany/contracts";

/**
 * 把 LessonScript 投影成只读报告用的 DirectionPlan 形状。
 *
 * 仅供 coverage / verification 复用现有通用检查；不是生产导演产物。
 */
export function directionPlanFromLessonScript(lessonScript: LessonScript): DirectionPlan {
  return {
    schemaVersion: "direction-plan/1",
    id: `lesson-${lessonScript.id}`,
    contentModelRef: lessonScript.contentModelRef,
    scenes: [
      {
        id: "lesson-script",
        role: "develop",
        beats: lessonScript.beats.map((beat) => ({
          id: beat.id,
          contentStepRef: beat.stepRef,
          semanticRefs: beat.narration.semanticRefs,
          ...(beat.heading ? { heading: beat.heading } : {}),
          visual: {
            requiredCapabilities: [],
            preferredCapabilities: [],
            emphasisRefs: beat.teaching.emphasisRefs,
            ...(beat.teaching.annotations ? { annotations: beat.teaching.annotations } : {}),
            ...(beat.teaching.revisit ? { revisit: beat.teaching.revisit } : {}),
            ...(beat.teaching.reference ? { reference: true } : {}),
          },
          narration: {
            text: beat.narration.text,
            sentences: beat.narration.sentences,
            claimRefs: beat.narration.claimRefs,
            semanticRefs: beat.narration.semanticRefs,
          },
          interactionIntents: [],
        })),
      },
    ],
    ...(lessonScript.lexicon ? { lexicon: lessonScript.lexicon } : {}),
    ...(lessonScript.omittedSteps ? { omittedSteps: lessonScript.omittedSteps } : {}),
    diagnostics: [],
  };
}
