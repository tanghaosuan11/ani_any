import { missingFeatures, type PlayableDocument } from "@aniany/contracts";

/**
 * Web 播放端（runtime 采样 + 本渲染器绘制）支持的播放特性（命名见 contracts 的 playableFeatures）。
 * 新增特性需在此登记；测试会检查合同里每个时间轴条目 / 补间属性 / 缓动 / 形状 / 画法都已登记。
 */
export const WEB_PLAYER_FEATURES: readonly string[] = [
  "timeline.show",
  "timeline.hide",
  "timeline.move",
  "timeline.highlight",
  "timeline.narration",
  "timeline.tween",
  "timeline.morph",
  "tween.translate",
  "tween.rotate",
  "tween.scale",
  "tween.opacity",
  "tween.dashOffset",
  "tween.draw",
  "easing.linear",
  "easing.easeOut",
  "easing.easeInOut",
  "easing.backOut",
  "highlight.fill",
  "highlight.box",
  "highlight.underline",
  "shape.text",
  "shape.image",
  "shape.path",
  "shape.rect",
  "shape.ellipse",
  "paint.fill",
  "paint.stroke",
  "paint.gradient",
  "paint.shadow",
  "camera",
  "ui.layer",
  "interaction.reveal",
  "interaction.choice",
  "interaction.slider",
  "interaction.fill",
  "interaction.match",
  "interaction.drag",
  "interaction.text",
  "interaction.states",
  "geometry.parametric",
];

/** 这份课程用到、但本播放端不认识的特性（为空 = 能完整播放）。 */
export function unsupportedFeatures(doc: Pick<PlayableDocument, "requires">): string[] {
  return missingFeatures(doc, WEB_PLAYER_FEATURES);
}
