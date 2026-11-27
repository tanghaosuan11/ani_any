import { createHash } from "node:crypto";

/** 引擎本地 SHA-256（避免依赖 pipeline，仅用于 buildFingerprint / artifactHash）。 */
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}
