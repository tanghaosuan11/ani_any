import type { DomainProfile } from "@aniany/domains";
import { looksLikeComputation } from "@aniany/authoring";

/** units 只服务 narrative/procedural；确定性求解器与计算/推导路径不生成，避免无效模型调用。 */
export function shouldGenerateExplanationUnits(profile: Pick<DomainProfile, "claims">, question: string): boolean {
  if (profile.claims?.(question) === true) return false;
  return !looksLikeComputation(question);
}
