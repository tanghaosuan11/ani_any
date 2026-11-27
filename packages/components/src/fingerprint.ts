import { contentHash } from "@aniany/contracts/hash";
import type { ComponentRecipe, ComponentSnapshot } from "@aniany/contracts";

type SnapshotWithoutHash = Omit<ComponentSnapshot, "contentHash">;

function manifestOf(component: ComponentRecipe) {
  return {
    type: component.type,
    version: component.version,
    measurementCapability: component.measurementCapability,
    rendererCapabilities: component.rendererCapabilities,
    semanticCategory: component.semanticCategory,
    implements: component.implements,
    parts: typeof component.parts === "function",
    references: typeof component.references === "function",
    anchors: typeof component.anchors === "function",
    measure: typeof component.measure === "function",
    validate: typeof component.validate === "function",
  };
}

/** 由组件清单与实现版本生成快照指纹；函数本身不参与哈希。 */
export function withComponentFingerprint(snapshot: SnapshotWithoutHash): ComponentSnapshot {
  return {
    ...snapshot,
    contentHash: contentHash({
      schemaVersion: snapshot.schemaVersion,
      id: snapshot.id,
      targetProfile: snapshot.targetProfile,
      components: snapshot.components.map(manifestOf),
    }),
  };
}
