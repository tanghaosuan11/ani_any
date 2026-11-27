import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CapabilitySnapshot, DirectionPolicy } from "@aniany/contracts";
import type { WorkflowExtras } from "./profile-types";
import { directionPolicyFor, profileFor } from "./profiles";

/** 冻结 Direction 输入：run 不存 Capability/Policy，baseline 记录当时的解析结果。 */
export interface ReplayInputs {
  domain: string;
  capability: CapabilitySnapshot;
  policy: DirectionPolicy;
}

interface RunMeta {
  domain?: string;
  practice?: WorkflowExtras["practice"];
  knowledgeConcepts?: number;
}

export function replayInputsOf(runDir: string): ReplayInputs | undefined {
  let meta: RunMeta;
  try {
    meta = JSON.parse(readFileSync(join(runDir, "meta.json"), "utf-8")) as RunMeta;
  } catch {
    return undefined;
  }
  const profile = profileFor(meta.domain ?? "general");
  const extras: WorkflowExtras = {
    ...(meta.practice !== undefined ? { practice: meta.practice } : {}),
    ...(meta.knowledgeConcepts !== undefined ? { knowledgeConcepts: meta.knowledgeConcepts } : {}),
  };
  return {
    domain: profile.id,
    capability: profile.capabilitySnapshot,
    policy: directionPolicyFor(profile, extras),
  };
}
