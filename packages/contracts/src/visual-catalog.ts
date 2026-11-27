import { z } from "zod";
import type { CapabilityDescriptor } from "./capability";

/**
 * 画面能力目录：每种能力属于哪个槽位、数据从哪来、有哪些回退。
 * 给 Director 的投影只取 beat.primary；这里不放组件名、坐标、模板或领域规则。
 */

export const VISUAL_SLOTS = [
  "beat.primary",
  "scene.board",
  "scene.reference",
  "scene.main",
  "step.overlay",
  "scene.aside",
  "ui.overlay",
] as const;
export type VisualSlot = (typeof VISUAL_SLOTS)[number];
export const VisualSlotSchema = z.enum(VISUAL_SLOTS);

/** 数据来源：组件直接给 / 计划产物 / 确定性引擎计算。 */
export const VisualSourceSchema = z.enum(["component", "plan", "engine"]);
export type VisualSource = z.infer<typeof VisualSourceSchema>;

export const VisualCatalogEntrySchema = z.object({
  /** 能力 id（如 visual.steps / visual.diagram.circuit）。 */
  capability: z.string().min(1),
  slot: VisualSlotSchema,
  source: VisualSourceSchema.optional(),
  /** 给能力快照用的说明（缺省用 id）。 */
  summary: z.string().optional(),
  /** 槽位内回退链（能力不可用时按顺序尝试）。 */
  fallbacks: z.array(z.string()).optional(),
  /** 同一能力的变体（如 plot 的 cartesian / numberline / statistics）。 */
  variants: z.array(z.string()).optional(),
  /** source=plan 时，计划产物里的 domain 如何映射到这个能力（如 circuit → visual.diagram.circuit）。 */
  artifactDomain: z.string().optional(),
});
export type VisualCatalogEntry = z.infer<typeof VisualCatalogEntrySchema>;

export const VisualCatalogSchema = z.object({
  entries: z.array(VisualCatalogEntrySchema),
});
export type VisualCatalog = z.infer<typeof VisualCatalogSchema>;

/** 由目录投影出 Director 的能力快照：只含 beat 主画面能力。 */
export function visualCapabilitiesOfCatalog(catalog: VisualCatalog): CapabilityDescriptor[] {
  return catalog.entries
    .filter((entry) => entry.slot === "beat.primary")
    .map((entry) => ({
      id: entry.capability,
      kind: "visual" as const,
      version: "1",
      summary: entry.summary ?? entry.capability,
      supports: [],
      refs: [],
      constraints: {},
      ...(entry.fallbacks && entry.fallbacks.length > 0 ? { fallbacks: [...entry.fallbacks] } : {}),
      platforms: ["web"],
    }));
}
