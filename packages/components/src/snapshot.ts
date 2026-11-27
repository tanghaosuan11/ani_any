import type { ComponentSnapshot } from "@aniany/contracts";
import { withComponentFingerprint } from "./fingerprint";
import type { VisualKit } from "./visual-kit";

export function componentSnapshotOf(id: string, kit: VisualKit, targetProfile = "web"): ComponentSnapshot {
  return withComponentFingerprint({
    schemaVersion: "component-snapshot/1",
    id,
    targetProfile,
    components: [...kit.components],
  });
}
