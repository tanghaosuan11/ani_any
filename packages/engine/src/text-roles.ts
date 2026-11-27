import type { SceneDocument } from "@aniany/contracts";
import { TEXT_ROLES } from "@aniany/core";

type DocNode = SceneDocument["scenes"][number]["nodes"][number];

/** 节点的文字角色展开成样式属性：角色给缺省值，节点上显式写的属性优先；未知角色原样保留。 */
export function resolveTextRole(node: DocNode): DocNode {
  const role = (node.props as Record<string, unknown>).textRole;
  const style = typeof role === "string" ? TEXT_ROLES[role] : undefined;
  return style ? { ...node, props: { ...style, ...node.props } } : node;
}

export function applyTextRoles(document: SceneDocument): SceneDocument {
  return {
    ...document,
    scenes: document.scenes.map((scene) => ({ ...scene, nodes: scene.nodes.map(resolveTextRole) })),
    ...(document.ui ? { ui: { ...document.ui, nodes: document.ui.nodes.map(resolveTextRole) } } : {}),
  };
}
