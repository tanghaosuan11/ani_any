import { describe, expect, it } from "vitest";
import type { BeatPlan, InteractionIntent, LessonBeat } from "@aniany/contracts";
import { lessonScriptPolicyFromDirection } from "@aniany/contracts";
import { direct, planLessonScript } from "@aniany/authoring";
import { generalDomainPack } from "@aniany/domains";
import { generalCapabilities } from "@aniany/domains/profiles";
import { goldenCases } from "./fixtures/golden";

function directionBeats(contentModel: (typeof goldenCases)[number]["contentModel"]): BeatPlan[] {
  return direct({
    contentModel,
    capability: generalCapabilities,
    frame: contentModel.frame,
    policy: generalDomainPack.direction,
  }).scenes.flatMap((scene) => scene.beats);
}

function intentOf(intent: Pick<InteractionIntent, "id" | "purpose" | "learnerAction" | "targetRefs">) {
  return {
    id: intent.id,
    purpose: intent.purpose,
    learnerAction: intent.learnerAction,
    targetRefs: intent.targetRefs,
  };
}

function scriptOf(beat: LessonBeat) {
  return {
    id: beat.id,
    stepRef: beat.stepRef,
    heading: beat.heading,
    narration: beat.narration,
    teaching: beat.teaching,
    interactions: beat.interactionIntents.map(intentOf),
  };
}

function directionOf(beat: BeatPlan) {
  return {
    id: beat.id,
    stepRef: beat.contentStepRef,
    heading: beat.heading,
    narration: beat.narration,
    teaching: {
      salience: beat.visual.salience,
      emphasisRefs: beat.visual.emphasisRefs,
      annotations: beat.visual.annotations,
      revisit: beat.visual.revisit,
      reference: beat.visual.reference,
    },
    interactions: beat.interactionIntents.map(intentOf),
  };
}

describe("Lesson Script 与 Direction 的 parity", () => {
  for (const golden of goldenCases) {
    it(`${golden.id}：Beat / 旁白 / 教学意图一致`, () => {
      const script = planLessonScript({ contentModel: golden.contentModel, policy: lessonScriptPolicyFromDirection(generalDomainPack.direction) });
      const direction = directionBeats(golden.contentModel);
      expect(script.beats.map(scriptOf)).toEqual(direction.map(directionOf));
    });
  }
});
