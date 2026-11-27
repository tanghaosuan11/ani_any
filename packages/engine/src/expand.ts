import type { ComponentRecipe, KernelNode, Rect, RecipeContext, SceneDocument, TermBox } from "@aniany/contracts";
import type { PlacedNode } from "./layout";
import type { Typesetter } from "./typeset";

/**
 * 确定性编译的内部模块：expand（prepare 之后）。
 *
 * 把 SceneDocument 的「语义组件」（componentType + props）用 ComponentRecipe.expand
 * 展开成内核树（shape-kernel），并给每个节点套 transform 定位（layout 阶段产生的 x/y）。
 *
 * 几何 / 样式 / 布局三分离的落点：expand 只产「几何内核」，位置是 layout 的 transform。
 * 节点 id 用 `sceneId:nodeId` 命名空间，供 timeline 引用（show/move/highlight）。
 */

export interface ExpandInput {
  document: SceneDocument;
  recipes: ComponentRecipe[];
  /** scene 内局部 nodeId → 布局结果（x/y/width/height）。 */
  placements: Map<string, PlacedNode>;
  /** 公式排版能力（可选注入，缺省时组件用 assetRef 编码 latex 兜底）。 */
  typeset?: Typesetter;
  /** 收集排版产物：`sceneId:nodeId` → term 元数据（含 bbox），供 timeline 消费 morph，无需再调排版。 */
  assetTerms?: Map<string, TermBox[]>;
  /** 各幕测量时使用的换行宽度（layout 给出），展开时原样传给组件，保证断行与测量一致。 */
  wrapWidths?: Map<string, number>;
  /** 节点级换行宽度（键 `sceneId:nodeId`），优先于幕级 wrapWidths。 */
  nodeWrapWidths?: Map<string, number>;
  /** 依附节点的目标位置框（键 `sceneId:nodeId`），与测量时相同。 */
  nodeTargets?: Map<string, Rect[]>;
  /** 各幕的浮层节点（layout 给出）：有浮层的幕，其余内容收进一个底层组，供浮层出现期间整体变淡。 */
  overlays?: ReadonlyMap<string, readonly string[]>;
}

/** 有浮层的幕里「浮层以外的内容」所在的组（只是结构，不画东西）；timeline 对它做整体变淡。 */
export function underlayNodeId(sceneId: string): string {
  return `${sceneId}:__underlay`;
}

/** 构造单个节点的展开上下文：局部引用 → 全局语义 id（`sceneId:nodeId[#part]`）。 */
export function ctxFor(
  sceneId: string,
  nodeId: string,
  typeset?: Typesetter,
  assetTerms?: Map<string, TermBox[]>,
  maxWidth?: number,
  targets?: Rect[]
): RecipeContext {
  const ns = `${sceneId}:${nodeId}`;
  return {
    ...(maxWidth !== undefined ? { maxWidth } : {}),
    ...(targets ? { targets } : {}),
    entityId: ns,
    ref: (localId, part) => {
      if (localId === "root") return ns;
      return `${ns}#${localId}${part ? `#${part}` : ""}`;
    },
    typesetMath: typeset
      ? (latex) => {
          const result = typeset.typeset(latex);
          assetTerms?.set(ns, result.terms);
          return result;
        }
      : undefined,
  };
}

export function expandScene(input: ExpandInput): KernelNode {
  const byType = new Map(input.recipes.map((r) => [r.type, r]));
  const sceneGroups: KernelNode[] = [];

  for (const scene of input.document.scenes) {
    const byNodeId = new Map(scene.nodes.map((n) => [n.id, n]));
    const groupOf = new Map<string, string>();
    for (const group of scene.groups ?? []) {
      for (const nodeId of group.nodeIds) groupOf.set(nodeId, group.id);
    }

    const expandNode = (node: SceneDocument["scenes"][number]["nodes"][number]): KernelNode | undefined => {
      const recipe = byType.get(node.componentType);
      if (!recipe) return undefined; // 未知组件在 validate 阶段已报错，这里跳过

      const wrap = input.nodeWrapWidths?.get(`${scene.id}:${node.id}`) ?? input.wrapWidths?.get(scene.id);
      const ctx = ctxFor(scene.id, node.id, input.typeset, input.assetTerms, wrap, input.nodeTargets?.get(`${scene.id}:${node.id}`));
      const subtree = recipe.expand(node.props, ctx);

      // 确保根节点 id = sceneId:nodeId（timeline 引用锚点）。
      let rooted = subtree;
      if (rooted.kind === "leaf" || rooted.kind === "group") {
        rooted = { ...rooted, id: ctx.ref("root") };
      }

      const placed = input.placements.get(node.id);

      if (placed) {
        const scale = placed.scale ?? 1;
        if (scale !== 1 || placed.x !== 0 || placed.y !== 0) {
          return {
            kind: "transform",
            matrix: { a: scale, b: 0, c: 0, d: scale, e: placed.x, f: placed.y },
            child: rooted,
          };
        }
      }
      return rooted;
    };

    const sceneChildren: KernelNode[] = [];
    const overlayIds = new Set(input.overlays?.get(scene.id) ?? []);
    const overlayChildren: KernelNode[] = [];
    const emittedGroups = new Set<string>();

    for (const node of scene.nodes) {
      const groupId = groupOf.get(node.id);
      if (groupId) {
        if (emittedGroups.has(groupId)) continue;
        emittedGroups.add(groupId);
        const group = (scene.groups ?? []).find((g) => g.id === groupId);
        const members = (group?.nodeIds ?? [])
          .map((id) => byNodeId.get(id))
          .filter((n): n is NonNullable<typeof n> => n !== undefined)
          .map((n) => expandNode(n))
          .filter((n): n is KernelNode => n !== undefined);
        // 组包一层 identity transform：renderer 才能把「整组动画」挂在这个 id 上。
        sceneChildren.push({
          kind: "transform",
          matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
          child: { kind: "group", id: `scene:${scene.id}:group:${groupId}`, children: members },
        });
        continue;
      }
      const nodeKernel = expandNode(node);
      if (nodeKernel) (overlayIds.has(node.id) ? overlayChildren : sceneChildren).push(nodeKernel);
    }

    // 场景 group：`scene:<sceneId>` 命名空间，供 scene 级 show/hide（换幕）。
    // 有浮层时：其余内容收进底层组（整体变淡），浮层在它之上；没有浮层的幕结构不变。
    const children = overlayChildren.length > 0 ? [{ kind: "group" as const, id: underlayNodeId(scene.id), children: sceneChildren }, ...overlayChildren] : sceneChildren;
    sceneGroups.push({ kind: "group", id: `scene:${scene.id}`, children });
  }

  return { kind: "group", children: sceneGroups };
}
