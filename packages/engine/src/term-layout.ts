import type { Scene, TermBox } from "@aniany/contracts";
import type { PlacedNode } from "./layout";

/** 单个 term 的布局：relX 相对公式左边，absX 是合并公式 placement 后的世界绝对位置。 */
export interface TermLayout {
  id: string;
  text: string;
  relX: number;
  absX: number;
  /** 世界绝对纵向位置（已含缩放）。 */
  absY: number;
  y: number;
  width: number;
  height: number;
}

/** 一个公式节点的统一布局（绝对位置 + 各 term 位置）。 */
export interface FormulaLayout {
  absX: number;
  absY: number;
  height: number;
  /** 布局给公式的内容缩放；relX 是缩放前的局部坐标，absX 已含缩放。 */
  scale: number;
  terms: TermLayout[];
}

/**
 * 合成 term 位置（位置单一来源）：
 * 把「公式的 placement（layout）」与「term 的相对偏移（排版 bbox）」在这里一次性合并成
 * `relX`（相对公式）与 `absX`（世界绝对）。timeline 只消费这份结果生成 move，
 * 不自行相加 placement 与 bbox，避免位置来源分散。
 */
export function resolveTermLayouts(
  scenes: Scene[],
  placements: Map<string, PlacedNode>,
  assetTerms: Map<string, TermBox[]>
): Map<string, FormulaLayout> {
  const out = new Map<string, FormulaLayout>();
  for (const scene of scenes) {
    for (const node of scene.nodes) {
      const terms = assetTerms.get(`${scene.id}:${node.id}`);
      if (!terms) continue;
      const placed = placements.get(node.id);
      const absX = placed?.x ?? 0;
      const absY = placed?.y ?? 0;
      const scale = placed?.scale ?? 1;
      out.set(`${scene.id}:${node.id}`, {
        absX,
        absY,
        height: placed?.height ?? 0,
        scale,
        terms: terms.map((term) => ({
          id: term.id,
          text: term.text,
          relX: term.bbox.x,
          absX: absX + term.bbox.x * scale,
          absY: absY + term.bbox.y * scale,
          y: term.bbox.y,
          width: term.bbox.width,
          height: term.bbox.height,
        })),
      });
    }
  }
  return out;
}

/** 单个 term 的 morph 计划：是否变化、滑移起点/终点（相对当前公式左）。 */
export interface TermMorph {
  id: string;
  text: string;
  changed: boolean;
  /** 起点（上一个公式里同文本 term 的世界位置换算到当前公式的局部坐标）；无则不滑移。 */
  fromRelX?: number;
  /** 起点纵向偏移（局部坐标；推导板书里从上一行飞下来时为负）。 */
  fromRelY?: number;
  /** 终点（相对当前公式左）。 */
  toRelX: number;
}

/**
 * 解析 term morph 计划（锚点匹配 + 位移计算集中在此，timeline 只消费）。
 *
 * 同一 scene 内按节点顺序，把「上一个公式」的 term 与「当前公式」的 term 按文本对齐，
 * 用 `transform.mapping` 判定哪些 term 发生变化（sign-flip/combine/divide）。
 * 这样 timeline 只消费结果，不读 props.latex / mapping，也不手拼位置。
 */
export function resolveTermMorphs(
  scenes: Scene[],
  termLayouts: Map<string, FormulaLayout>
): Map<string, TermMorph[]> {
  const out = new Map<string, TermMorph[]>();
  for (const scene of scenes) {
    let prev: FormulaLayout | undefined;
    for (const node of scene.nodes) {
      const layout = termLayouts.get(`${scene.id}:${node.id}`);
      if (!layout) continue;

      const props = node.props as Record<string, unknown>;
      const mapping =
        (props.transform as { mapping?: Array<{ from: string; to: string; kind: string }> } | undefined)?.mapping ?? [];
      const changedTexts = new Set(
        mapping
          .filter((m) => m.kind !== "same" && m.kind !== "vanished" && m.to)
          .map((m) => m.to.trim())
      );

      const prevPool = prev ? [...prev.terms] : [];
      const takePrev = (text: string) => {
        const i = prevPool.findIndex((p) => p.text.trim() === text.trim());
        return i < 0 ? undefined : prevPool.splice(i, 1)[0];
      };

      out.set(
        `${scene.id}:${node.id}`,
        layout.terms.map((term) => {
          const prevTerm = takePrev(term.text);
          return {
            id: term.id,
            text: term.text,
            changed: changedTexts.has(term.text.trim()),
            ...(prevTerm && prev
              ? {
                  fromRelX: (prevTerm.absX - layout.absX) / layout.scale,
                  fromRelY: (prevTerm.absY - (layout.absY + term.y * layout.scale)) / layout.scale,
                }
              : {}),
            toRelX: term.relX,
          };
        })
      );
      prev = layout;
    }
  }
  return out;
}
