import type { AssetSource, PracticePolicy } from "@aniany/contracts";
import type { VisionModel } from "@aniany/models";

export interface WorkflowExtras {
  vision?: VisionModel;
  assetSource?: AssetSource;
  /** 覆盖领域策略里的自动练习设置（off/match/drag）。 */
  practice?: PracticePolicy;
  /** 覆盖 DirectionPolicy.objectScenes。 */
  objects?: boolean;
  /** 覆盖 DirectionPolicy.limits.maxKnowledgeConcepts（文档 lesson 限制定义串讲数量）。 */
  knowledgeConcepts?: number;
  /** 对未核实主张加限定措辞；与 content-model claimStatus 一起开关。 */
  hedgeUnverified?: boolean;
  /** 计算类课不生成情景面板。 */
  scenarioSkipComputed?: boolean;
  /** 实验：Knowledge 生成 explanationUnits。 */
  explanationUnits?: boolean;
  /** 作者链路；缺省 scene-staging，legacy 仅用于回滚。 */
  stagingMode?: "legacy" | "scene-staging";
}
