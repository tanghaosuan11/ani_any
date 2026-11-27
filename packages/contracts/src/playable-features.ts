import type { KernelNode } from "./shape-kernel";
import type { AnyPlayableDocument } from "./playable";

/**
 * 播放格式特性（协议函数）：按 playable 实际用到的内容推出它需要的播放能力。
 *
 * compile 把结果写进 `PlayableDocument.requires`；每种播放端（Web / 原生 / 小程序）声明自己支持的特性，
 * 加载时按名字比对，旧播放端能发现「这份课程用到了我不认识的新特性」，不会静默退化。
 *
 * 命名：`timeline.<条目>`、`tween.<属性>`、`easing.<缓动>`、`highlight.<样式>`、`shape.<形状>`、`paint.<画法>`、
 * `interaction.<交互>`，以及 `camera`、`ui.layer`。结果去重并排序（确定性）。
 */
export function playableFeatures(doc: Omit<AnyPlayableDocument, "requires">): string[] {
  const features = new Set<string>();
  const easing = (name: string | undefined) => {
    if (name) features.add(`easing.${name}`);
  };
  for (const entry of doc.timeline) {
    features.add(`timeline.${entry.kind}`);
    if (entry.kind === "tween") {
      features.add(`tween.${entry.property}`);
      for (const keyframe of entry.keyframes) easing(keyframe.easing);
    } else if (entry.kind === "morph") {
      for (const keyframe of entry.keyframes) easing(keyframe.easing);
    } else if (entry.kind === "move") {
      easing(entry.easing);
    } else if (entry.kind === "highlight") {
      features.add(`highlight.${entry.style}`);
    }
  }
  if (doc.camera && doc.camera.length > 0) {
    features.add("camera");
    for (const keyframe of doc.camera) easing(keyframe.easing);
  }
  const walk = (node: KernelNode) => {
    if (node.kind === "leaf") {
      features.add(`shape.${node.shape.kind}`);
      for (const paint of node.paint) features.add(`paint.${paint.kind}`);
    } else if (node.kind === "group") {
      node.children.forEach(walk);
    } else if (node.kind === "transform") {
      walk(node.child);
    }
  };
  walk(doc.scene.root);
  if (doc.ui) {
    features.add("ui.layer");
    walk(doc.ui.root);
  }
  for (const interaction of doc.interactions ?? []) {
    features.add("feature" in interaction ? interaction.feature : `interaction.${interaction.kind}`);
    if ("payload" in interaction && hasStateLayers(interaction.payload)) features.add("interaction.states");
  }
  if ("parametric" in doc && doc.parametric && Object.keys(doc.parametric).length > 0) features.add("geometry.parametric");
  return [...features].sort();
}

/** 播放端缺少的特性（requires 里有、supported 里没有的）。旧 playable 没有 requires，视为没有要求。 */
export function missingFeatures(doc: Pick<AnyPlayableDocument, "requires">, supported: Iterable<string>): string[] {
  const have = new Set(supported);
  return (doc.requires ?? []).filter((feature) => !have.has(feature));
}

/** 交互 payload 是否带 compile 生成的选项状态层。 */
function hasStateLayers(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const options = (payload as { options?: unknown }).options;
  return Array.isArray(options) && options.some((option) => option !== null && typeof option === "object" && "states" in option);
}
