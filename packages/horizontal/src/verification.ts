import type {
  Claim,
  ContentModel,
  Diagnostic,
  DirectionPlan,
  KnowledgePack,
  LessonScript,
  VerificationChecks,
  VerificationReport,
} from "@aniany/contracts";
import { directionPlanFromLessonScript } from "./lesson-adapters";

/**
 * verification 横向能力：旁白的主张溯源与不确定性检查。只报告，不修改被验证产物。
 *
 * 溯源依据是内容步骤的支撑主张（Step.claimRefs → 旁白 narration.claimRefs）；它只记确定的关联，
 * 所以「没有支撑主张」只给 info（溯源覆盖情况），不算错。
 */

/** 兼容别名：报告的具体类型由 contracts 的 schema 推导。 */
export type VerificationReportConcrete = VerificationReport;

const VERIFICATION_SCHEMA_VERSION = "verification/2" as const;

/** 不陈述主张的步骤：读题、知识点介绍，不参与溯源覆盖统计。 */
const NON_ASSERTING_KINDS = new Set(["given", "knowledge"]);

export function verifyLessonScript(
  knowledgePack: KnowledgePack,
  contentModel: ContentModel,
  lessonScript: LessonScript
): VerificationReportConcrete {
  return verify(knowledgePack, contentModel, directionPlanFromLessonScript(lessonScript));
}

export function verify(
  knowledgePack: KnowledgePack,
  contentModel: ContentModel,
  directionPlan: DirectionPlan
): VerificationReportConcrete {
  const claimsById = new Map(knowledgePack.claims.map((c) => [c.id, c]));
  const stepsById = new Map((contentModel.steps ?? []).map((s) => [s.id, s]));
  const diagnostics: Diagnostic[] = [];

  const unverified = knowledgePack.claims
    .filter((c) => c.verification === "unverified" || c.verification === "assumption")
    .map((c) => c.id);
  const conflicting = knowledgePack.claims.filter((c) => c.verification === "conflicting").map((c) => c.id);

  const unknownClaimRefs = new Set<string>();
  const uncertainNarrated: VerificationChecks["uncertainNarrated"] = [];
  const backedSteps = new Set<string>();
  const narratedSteps = new Set<string>();
  for (const scene of directionPlan.scenes) {
    for (const beat of scene.beats) {
      const step = stepsById.get(beat.contentStepRef);
      if (step && !NON_ASSERTING_KINDS.has(step.kind ?? "")) narratedSteps.add(step.id);
      for (const ref of beat.narration.claimRefs) {
        const claim = claimsById.get(ref);
        if (!claim) {
          unknownClaimRefs.add(ref);
          continue;
        }
        backedSteps.add(beat.contentStepRef);
        if (claim.verification !== "verified" && !/^(一般认为|存在争议|按假设)/.test(beat.narration.text)) {
          uncertainNarrated.push({ beatId: beat.id, claimId: ref, verification: claim.verification });
        }
      }
    }
  }

  for (const ref of unknownClaimRefs) {
    diagnostics.push({ code: "VERIFICATION_UNKNOWN_CLAIM", severity: "error", message: `旁白引用了不存在的主张 ${ref}`, targetRef: ref });
  }
  for (const item of uncertainNarrated) {
    diagnostics.push({
      code: "VERIFICATION_UNCERTAIN_NARRATED",
      severity: "warning",
      message: `beat ${item.beatId} 讲了状态为 ${item.verification} 的主张 ${item.claimId}（不确定的事实不应讲成确定结论）`,
      targetRef: item.beatId,
    });
  }

  const unbackedSteps = [...narratedSteps].filter((id) => !backedSteps.has(id));
  if (unbackedSteps.length > 0) {
    diagnostics.push({
      code: "VERIFICATION_UNBACKED_STEPS",
      severity: "info",
      message: `${unbackedSteps.length} 个讲解步骤没有可溯源的支撑主张：${unbackedSteps.join(", ")}`,
    });
  }

  // 结论置信：讲了结论却置信不高时提示。
  const narratesConclusion = [...narratedSteps].some((id) => stepsById.get(id)?.kind === "conclusion");
  const conclusionConfidence = narratesConclusion ? knowledgePack.conclusion?.confidence : undefined;
  if (conclusionConfidence === "low" || conclusionConfidence === "medium") {
    diagnostics.push({
      code: "VERIFICATION_CONCLUSION_CONFIDENCE",
      severity: conclusionConfidence === "low" ? "warning" : "info",
      message: `结论置信为 ${conclusionConfidence}，旁白仍直接给出答案`,
    });
  }

  return {
    schemaVersion: VERIFICATION_SCHEMA_VERSION,
    checks: {
      totalClaims: knowledgePack.claims.length,
      unverified,
      conflicting,
      unknownClaimRefs: [...unknownClaimRefs],
      uncertainNarrated,
      unbackedSteps,
      ...(conclusionConfidence ? { conclusionConfidence } : {}),
    },
    diagnostics,
  };
}

/** 便捷判断：claim 是否属于明确事实（供 Director 判断是否可写成确定结论）。 */
export function isDeterminateClaim(claim: Claim): boolean {
  return claim.verification === "verified" && claim.confidence === "high";
}
