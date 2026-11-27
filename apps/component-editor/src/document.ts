import type { SceneDocument } from "@aniany/contracts";

export interface DocumentNodeRef {
  sceneId: string;
  nodeId: string;
  componentType: string;
  props: Record<string, unknown>;
}

/** 只列场景节点；界面层节点 id 可能与场景节点重名，暂不参与写回。 */
export function documentNodes(document: SceneDocument): DocumentNodeRef[] {
  return document.scenes.flatMap((scene) =>
    scene.nodes.map((node) => ({
      sceneId: scene.id,
      nodeId: node.id,
      componentType: node.componentType,
      props: node.props,
    }))
  );
}

export function documentNode(document: SceneDocument, nodeId: string): DocumentNodeRef | undefined {
  return documentNodes(document).find((node) => node.nodeId === nodeId);
}

/** 不可变写回：找不到节点抛错，调用方据此停止写回，避免保存到错误位置。 */
export function patchNodeProps(document: SceneDocument, nodeId: string, props: Record<string, unknown>): SceneDocument {
  let found = false;
  const scenes = document.scenes.map((scene) => ({
    ...scene,
    nodes: scene.nodes.map((node) => {
      if (node.id !== nodeId) return node;
      found = true;
      return { ...node, props };
    }),
  }));
  if (!found) throw new Error(`文档里没有节点 ${nodeId}`);
  return { ...document, scenes };
}
