import type { Scene } from "@aniany/contracts";
import type { Insets } from "@aniany/core";
import type { LayoutStrategy, PlacedNode } from "./layout";
import { fillScaleCap, readAlign, readRegion, sceneContentScale, scaled, titleBand, wantsFill } from "./layout-shared";
import type { Size } from "./measure";

/** fill 内容至少缩到这个比例；再小就交给越界诊断，避免文字不可读。 */
const MIN_FILL_SCALE = 0.6;

/** center（居中覆盖）与 lecture（标题带 + 内容带）两种模板。 */

/** 居中覆盖：整幕节点摆在安全区中央（原地演变 / 公式 morph 依赖）。 */
function placeCenter(
  scene: Scene,
  sizes: Map<string, Size>,
  canvas: { width: number; height: number },
  inset: Insets,
  contentScale: number
): PlacedNode[] {
  const align = readAlign(scene);
  const regionWidth = Math.max(0, canvas.width - inset.left - inset.right);
  const regionHeight = Math.max(0, canvas.height - inset.top - inset.bottom);
  // 声明 fill 且只有一个内容节点时放宽上限（与 lecture 单内容一致），仍受「放得进区域」约束。
  const fill = wantsFill(scene) && scene.nodes.length === 1;
  const maxScale = contentScale * (fill ? fillScaleCap(scene.nodes[0]!) : 1);
  const scale = sceneContentScale(
    scene.nodes.map((node) => sizes.get(node.id)!),
    { width: regionWidth, height: regionHeight },
    maxScale,
    fill ? MIN_FILL_SCALE : 1
  );
  return scene.nodes.map((node) => {
    const size = sizes.get(node.id)!;
    const width = Math.round(size.width * scale);
    const height = Math.round(size.height * scale);
    const x =
      align === "left"
        ? inset.left
        : align === "right"
          ? canvas.width - inset.right - width
          : Math.round(inset.left + (regionWidth - width) / 2);
    const y = Math.round(inset.top + (regionHeight - height) / 2);
    return scaled(node.id, size, x, y, scale);
  });
}

/** 讲解模板：标题节点放顶部标题带，其余内容居中于内容带（底部留字幕带）。 */
function placeLecture(
  scene: Scene,
  sizes: Map<string, Size>,
  canvas: { width: number; height: number },
  inset: Insets,
  contentScale: number
): PlacedNode[] {
  const band = titleBand(scene, sizes, canvas, inset, contentScale);
  const contentTop = inset.top + band.height;
  const contentBottom = canvas.height - inset.bottom;
  const regionWidth = Math.max(0, canvas.width - inset.left - inset.right);
  const contentHeight = Math.max(0, contentBottom - contentTop);
  const contentNodes = scene.nodes.filter((node) => readRegion(node) === "content");
  // 声明 fill 且只有一个内容节点时额外放大填满内容带（与 center 同一规则）；多节点统一按讲解内容比例。
  const fill = wantsFill(scene) && contentNodes.length === 1;
  const maxScale = fill ? contentScale * fillScaleCap(contentNodes[0]!) : contentScale;
  const scale = sceneContentScale(
    contentNodes.map((node) => sizes.get(node.id)!),
    { width: regionWidth, height: contentHeight },
    maxScale,
    fill ? MIN_FILL_SCALE : 1
  );

  return scene.nodes.map((node) => {
    const size = sizes.get(node.id)!;
    if (readRegion(node) === "title") return band.place(node.id, size);
    const width = Math.round(size.width * scale);
    const height = Math.round(size.height * scale);
    const x = Math.round(inset.left + (regionWidth - width) / 2);
    const y = Math.round(contentTop + (contentHeight - height) / 2);
    return scaled(node.id, size, x, y, scale);
  });
}


export const centerStrategy: LayoutStrategy = {
  id: "center",
  accumulate: false,
  layout(scene, sizes, ctx) {
    const canvas = ctx.explicit ?? ctx.base;
    return { nodes: placeCenter(scene, sizes, canvas, ctx.inset, ctx.contentScale), canvas };
  },
};

export const lectureStrategy: LayoutStrategy = {
  id: "lecture",
  accumulate: false,
  layout(scene, sizes, ctx) {
    const canvas = ctx.explicit ?? ctx.base;
    return { nodes: placeLecture(scene, sizes, canvas, ctx.inset, ctx.contentScale), canvas };
  },
};
