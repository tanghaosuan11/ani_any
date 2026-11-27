/**
 * @aniany/contracts：V2 合同的唯一权威来源。
 *
 * 只包含类型 / Schema / 协议函数，无组件与阶段实现（依赖方向的最底层，不依赖任何 @aniany 包）。
 * 所有跨阶段产物、能力描述、ID/版本约定、错误码前缀都从这里导出。
 */

// 核心机制
export * from "./schema";
export * from "./diagnostic";
export * from "./envelope";
export * from "./stage";
export * from "./versions";
export * from "./ids";

// 阶段合同
export * from "./source";
export * from "./answer-document";
export * from "./knowledge";
export * from "./derivation";
export * from "./content-model";
export * from "./lesson-script";
export * from "./direction";
export * from "./composition";
export * from "./compile";
export * from "./scenario";
export * from "./flow";
export * from "./plot";
export * from "./object-scene";
export * from "./geometry";

// 能力与注册表
export * from "./capability";
export * from "./visual-catalog";
export * from "./visual-environment";
export * from "./component";
export * from "./pattern";
export * from "./domain-pack";
export * from "./staging-policy";

// 横向能力
export * from "./horizontal";

// 运行时补帧动画词汇
export * from "./animation";

// 运行时可播放合同
export * from "./interaction";
export * from "./interaction-choice";
export * from "./interaction-slider";
export * from "./interaction-fill";
export * from "./interaction-text";
export * from "./interaction-match";
export * from "./interaction-drag";
export * from "./parametric";
export * from "./interaction-reveal";
export * from "./interaction-registry";
export * from "./effect";
export * from "./runtime-state";
export * from "./playable";
export * from "./playable-features";

// L0 形状内核
export * from "./shape-kernel";

// 锚点系统
export * from "./anchor";

// 组件配方
export * from "./component-recipe";
export * from "./component-editor";

// 示意图装配（符号库 + 连线，数据/运行时能力）
export * from "./diagram";

// 示意图图模型（parts/constraints，供约束求解）
export * from "./diagram-graph";

// 分层 IR：FigurePlan（LLM DSL）与 FigureGraph（编译器 IR）
export * from "./figure";

