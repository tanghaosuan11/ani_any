import { z } from "zod";

/**
 * 能力描述（CapabilityDescriptor）。
 *
 * Director 只认 Capability，不认组件名：新增组件不改 Director，
 * 新增能力只改其输入内容，不改代码和合同。
 */
export const CapabilityDescriptorSchema = z.object({
  id: z.string(),
  kind: z.enum(["visual", "interaction"]),
  version: z.string(),
  summary: z.string(),
  supports: z.array(z.string()),
  refs: z.array(z.string()),
  constraints: z.record(z.string(), z.unknown()),
  /** TODO: 还没有消费者；direction 校验能力时未按降级链处理。 */
  fallbacks: z.array(z.string()).optional(),
  platforms: z.array(z.string()),
});
export type CapabilityDescriptor = z.infer<typeof CapabilityDescriptorSchema>;

/**
 * 能力快照（CapabilitySnapshot）：给 Director / Interaction 的能力清单。
 */
export const CapabilitySnapshotSchema = z.object({
  schemaVersion: z.literal("capability-snapshot/1"),
  id: z.string(),
  targetProfile: z.string(),
  visual: z.array(CapabilityDescriptorSchema),
  interaction: z.array(CapabilityDescriptorSchema),
  contentHash: z.string(),
});
export type CapabilitySnapshot = z.infer<typeof CapabilitySnapshotSchema>;
