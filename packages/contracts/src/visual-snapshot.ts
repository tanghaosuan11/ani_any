import { contentHash } from "./hash";
import type { CapabilitySnapshot } from "./capability";
import { visualCapabilitiesOfCatalog, type VisualCatalog } from "./visual-catalog";

export interface SnapshotFromCatalogOptions {
  id: string;
  targetProfile?: string;
  interaction?: CapabilitySnapshot["interaction"];
}

/** 由目录投影出完整能力快照；contentHash 从内容计算，避免手写常量与目录漂移。 */
export function capabilitySnapshotFromCatalog(catalog: VisualCatalog, options: SnapshotFromCatalogOptions): CapabilitySnapshot {
  const body = {
    schemaVersion: "capability-snapshot/1" as const,
    id: options.id,
    targetProfile: options.targetProfile ?? "web",
    visual: visualCapabilitiesOfCatalog(catalog),
    interaction: options.interaction ?? [],
  };
  return { ...body, contentHash: contentHash(body) };
}
