import { z } from "zod";
import { DiagnosticSchema } from "./diagnostic";
import type { ComponentSnapshot } from "./component";

/**
 * 阶段：compile，确定性编译。
 *
 * compile 只读 document，不读 bindings、不读 ContentModel / DirectionPlan。
 * 内部模块，非持久化阶段：prepare → measure → layout → timeline → validate → package。
 */

/**
 * 编译设置。
 *
 * 含运行时 ComponentSnapshot（见 component.ts），属运行时对象，不是纯数据 Artifact；
 * 用 TS 类型表达，不逐字段 zod 校验。
 */
export interface CompileSettings {
  themePreset: string;
  measurerProfile: string;
  layoutEngine: { id: string; version: string };
  components: ComponentSnapshot;
  limits: Record<string, number>;
  /**
   * 输出视口（相机取景框）。缺省时等于画布（= 无相机，1:1，行为不变）。
   * 画布尺寸仍由 `limits.canvasWidth/canvasHeight` 决定（v1）。
   */
  viewport?: { width: number; height: number };
  /** 讲解内容相对屏幕比例（设备配置）；缺省 core.CONTENT_RATIO。所有版式与界面层浮层共用。 */
  contentRatio?: number;
}

/**
 * 编译产物（CompiledArtifact）。
 * schemaVersion 为 "compiled-artifact/3"。
 */
export const CompiledArtifactSchema = z.object({
  schemaVersion: z.literal("compiled-artifact/3"),
  artifactId: z.string(),
  documentRevision: z.string(),
  buildFingerprint: z.string(),
  artifactHash: z.string(),
  /** encode 后的可播放数据。 */
  playable: z.string(),
  ok: z.boolean(),
  issues: z.array(DiagnosticSchema),
});
export type CompiledArtifact = z.infer<typeof CompiledArtifactSchema>;
