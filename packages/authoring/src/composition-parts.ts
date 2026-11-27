import { factPartOf, type ComponentSnapshot, type DirectionPlan, type SceneDocument } from "@aniany/contracts";
import type { DocumentNode } from "./composition-content";

/**
 * composition 的事实部件模块：讲到某事实时出现对应部件，只引用组件声明过的 parts。
 * 没讲到的实体部件随宿主出现；已由别的机制安排的节点（skip）不动。
 */

type ScenePlan = DirectionPlan["scenes"][number];
type PartChange = NonNullable<SceneDocument["scenes"][number]["beats"][number]["partChanges"]>[number];

export function factPartReveals(
  scenePlan: ScenePlan,
  nodes: readonly DocumentNode[],
  components: ComponentSnapshot,
  skip: ReadonlySet<string>
): Map<string, PartChange[]> {
  const byBeat = new Map<string, PartChange[]>();
  const add = (beatId: string, change: PartChange) => byBeat.set(beatId, [...(byBeat.get(beatId) ?? []), change]);
  for (const node of nodes) {
    if (skip.has(node.id)) continue;
    const recipe = components.components.find((c) => c.type === node.componentType);
    // 组件声明部件的顺序 = 阅读顺序：同一拍里一起出现的部件按它错开（组件最清楚自己的版面）。
    const order = new Map((recipe?.parts?.(node.props) ?? []).map((spec, index) => [spec.name, index]));
    if (order.size === 0) continue;
    const hostIndex = Math.max(0, scenePlan.beats.findIndex((beat) => beat.id === node.beatId));
    const host = scenePlan.beats[hostIndex];
    if (!host) continue;
    const shown = new Set<string>();
    const reveal = (beatId: string, names: string[]) => {
      for (const name of names.sort((a, b) => order.get(a)! - order.get(b)!)) add(beatId, { part: `${node.id}#${name}`, action: "show", sentence: 0 });
    };
    for (const beat of scenePlan.beats.slice(hostIndex)) {
      const names = [...beat.semanticRefs, ...beat.visual.emphasisRefs]
        .flatMap((ref) => [factPartOf("entity", ref), factPartOf("relation", ref)])
        .filter((name) => order.has(name) && !shown.has(name));
      const fresh = [...new Set(names)];
      fresh.forEach((name) => shown.add(name));
      reveal(beat.id, fresh);
    }
    // 没讲到的实体部件：随宿主出现（排在讲到的之后），保证画面完整。
    const entityPrefix = factPartOf("entity", "");
    reveal(host.id, [...order.keys()].filter((name) => !shown.has(name) && name.startsWith(entityPrefix)));
  }
  return byBeat;
}

/** 聚光灯只保留当前可见的部件：隐藏部件无法被突出，留在 spotlight 里只会让语义自相矛盾。 */
export function visiblePartSpotlights(
  scenePlan: ScenePlan,
  partChanges: ReadonlyMap<string, readonly PartChange[]>,
  spotlights: ReadonlyMap<string, readonly string[]>
): Map<string, string[]> {
  const visible = new Map<string, boolean>();
  const result = new Map<string, string[]>();
  for (const beat of scenePlan.beats) {
    for (const change of partChanges.get(beat.id) ?? []) visible.set(change.part, change.action === "show");
    const lit = (spotlights.get(beat.id) ?? []).filter((part) => visible.get(part) !== false);
    if (lit.length > 0) result.set(beat.id, lit);
  }
  return result;
}

/** 聚光灯：强调某事实时突出对应部件及依赖它的部件；其它部件由 compile 压暗。 */
export function factPartSpotlights(
  scenePlan: ScenePlan,
  nodes: readonly DocumentNode[],
  components: ComponentSnapshot,
  skip: ReadonlySet<string>
): Map<string, string[]> {
  const byBeat = new Map<string, string[]>();
  for (const node of nodes) {
    if (skip.has(node.id)) continue;
    const specs = components.components.find((c) => c.type === node.componentType)?.parts?.(node.props) ?? [];
    const declared = new Set(specs.map((spec) => spec.name));
    if (declared.size === 0) continue;
    for (const beat of scenePlan.beats) {
      const focus = beat.visual.emphasisRefs.flatMap((ref) => [factPartOf("entity", ref), factPartOf("relation", ref)]).filter((name) => declared.has(name));
      if (focus.length === 0) continue;
      const linked = specs.filter((spec) => spec.dependsOn?.some((dep) => focus.includes(dep))).map((spec) => spec.name);
      byBeat.set(beat.id, [...(byBeat.get(beat.id) ?? []), ...[...new Set([...focus, ...linked])].map((name) => `${node.id}#${name}`)]);
    }
  }
  return byBeat;
}
