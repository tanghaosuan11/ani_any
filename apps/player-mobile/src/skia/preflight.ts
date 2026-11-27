import type { KernelNode } from "@aniany/contracts";

/** 清点这份 playable 里 Skia 后端还画不了的特性。 */
export interface Preflight {
  nodes: number;
  unsupported: Array<{ feature: string; count: number }>;
}

export function preflight(roots: Array<KernelNode | undefined>): Preflight {
  const counts = new Map<string, number>();
  const bump = (feature: string): void => {
    counts.set(feature, (counts.get(feature) ?? 0) + 1);
  };
  let nodes = 0;

  const walk = (node: KernelNode | undefined): void => {
    if (!node) return;
    nodes++;
    if (node.kind === "transform") return walk(node.child);
    if (node.kind === "group") {
      // text / image 没有可用几何做 clip，只能不裁剪。
      if (node.clip && (node.clip.kind === "text" || node.clip.kind === "image")) bump("clip.unsupported");
      for (const child of node.children) walk(child);
      return;
    }
    // 内联 SVG 由 Skia 的 SVG 模块兜底；画不了的是位图 / 资源 id。
    if (node.shape.kind === "image" && !node.shape.assetRef.startsWith("<svg")) bump("shape.image");
  };

  for (const root of roots) walk(root);
  return {
    nodes,
    unsupported: [...counts].map(([feature, count]) => ({ feature, count })).sort((a, b) => a.feature.localeCompare(b.feature)),
  };
}
