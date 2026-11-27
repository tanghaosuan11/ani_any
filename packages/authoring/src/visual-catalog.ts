import {
  type ComponentSnapshot,
  type DirectionPolicy,
  type VisualCatalog,
  type VisualCatalogEntry,
} from "@aniany/contracts";

/**
 * composition 侧的画面能力目录工具。
 *
 * - Director 的快照由目录投影（只取 beat.primary），以目录为准；
 * - 主画面能力过滤：非 beat.primary 的能力不能出现在 beat.visual.requiredCapabilities 里；
 * - 一致性检查：组件实现的能力必须在目录里、目录里的能力必须有组件实现。
 */

export function indexVisualCatalog(catalog?: VisualCatalog): Map<string, VisualCatalogEntry> {
  return new Map((catalog?.entries ?? []).map((entry) => [entry.capability, entry]));
}

/** 只保留目录里属于 beat 主画面的能力；没有目录时保持原顺序（旧装配/测试）。 */
export function primaryCapabilitiesFor(required: string[], catalog?: VisualCatalog): string[] {
  if (!catalog) return required;
  const byId = indexVisualCatalog(catalog);
  return required.filter((capability) => byId.get(capability)?.slot === "beat.primary");
}

export interface CatalogIssue {
  code: "VISUAL_CATALOG_DUPLICATE" | "VISUAL_CATALOG_NO_COMPONENT" | "VISUAL_CATALOG_UNREGISTERED";
  message: string;
  targetRef: string;
}

/** 目录与组件快照的一致性：组件实现的能力必须在目录里，目录里的能力必须有组件实现。 */
export function catalogIssues(catalog: VisualCatalog, components: ComponentSnapshot): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  const byCapability = indexVisualCatalog(catalog);
  const seen = new Set<string>();
  for (const entry of catalog.entries) {
    if (seen.has(entry.capability)) {
      issues.push({ code: "VISUAL_CATALOG_DUPLICATE", message: `能力在目录里重复：${entry.capability}`, targetRef: entry.capability });
    }
    seen.add(entry.capability);
    if (!components.components.some((component) => component.implements.includes(entry.capability))) {
      issues.push({ code: "VISUAL_CATALOG_NO_COMPONENT", message: `目录里的能力没有组件实现：${entry.capability}`, targetRef: entry.capability });
    }
  }
  for (const component of components.components) {
    for (const capability of component.implements) {
      if (!byCapability.has(capability)) {
        issues.push({ code: "VISUAL_CATALOG_UNREGISTERED", message: `组件 ${component.type} 实现的能力不在目录里：${capability}`, targetRef: capability });
      }
    }
  }
  return issues;
}

/** 导演策略里的主画面能力必须出现在目录的 beat.primary 里。 */
export function policyCapabilitiesOutsideCatalog(catalog: VisualCatalog, policy: DirectionPolicy): string[] {
  const byCapability = indexVisualCatalog(catalog);
  return (policy.visualCapabilities ?? []).filter((capability) => byCapability.get(capability)?.slot !== "beat.primary");
}
