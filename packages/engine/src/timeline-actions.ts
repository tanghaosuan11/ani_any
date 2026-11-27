import type { AnimationAction, Scene, TimelineEntry } from "@aniany/contracts";

/**
 * timeline 的「幕级声明动作」模块：authoring 声明的补间轨道与 AnimationPlan（at 相对幕起点）→ 全局时间轴条目。
 */

function animationActionEnd(action: AnimationAction, sceneStart: number): number {
  switch (action.kind) {
    case "show":
      return sceneStart + action.at + (action.duration ?? 0);
    case "hide":
      return sceneStart + action.at;
    case "tween":
      return sceneStart + Math.max(...action.keyframes.map((k) => k.at));
    case "highlight":
    case "move":
      return sceneStart + action.at + action.duration;
    default:
      return sceneStart;
  }
}

/** 幕级补间轨道 + 声明式动作 → 条目；返回条目与显式动作的最晚结束时刻（不早于幕起点）。 */
export function sceneActionEntries(scene: Scene, sceneStart: number): { entries: TimelineEntry[]; end: number } {
  const entries: TimelineEntry[] = [];
  // 场景级补间轨道（authoring 声明，at 相对场景起点）→ playable 全局 tween 条目。
  for (const anim of scene.animations ?? []) {
    // 结构化目标：node 直接加场景前缀；group 映射到内核编组 id。
    const targetId =
      anim.target.kind === "group"
        ? `scene:${scene.id}:group:${anim.target.id}`
        : `${scene.id}:${anim.target.id}`;
    entries.push({
      kind: "tween",
      sceneId: scene.id,
      beatId: scene.beats[0]?.id ?? "",
      nodeId: targetId,
      property: anim.property,
      ...(anim.pivot ? { pivot: anim.pivot } : {}),
      keyframes: anim.keyframes.map((k) => ({ ...k, at: sceneStart + k.at })),
    });
  }

  // 场景级声明式动作（AnimationPlan）：相对场景起点，转为 playable 时间轴。
  for (const action of scene.animation?.actions ?? []) {
    const isGroup = action.target.kind === "group";
    const [baseId, inlinePart] = isGroup ? [action.target.id, undefined] : action.target.id.split("#");
    const targetId = isGroup ? `scene:${scene.id}:group:${baseId}` : `${scene.id}:${baseId}`;
    const beatId = scene.beats[0]?.id ?? "";

    if (action.kind === "show") {
      entries.push({
        kind: "show",
        sceneId: scene.id,
        beatId,
        nodeId: targetId,
        at: sceneStart + action.at,
        duration: action.duration ?? 0,
        ...(action.fade !== undefined ? { fade: action.fade } : {}),
      });
    } else if (action.kind === "hide") {
      entries.push({
        kind: "hide",
        sceneId: scene.id,
        beatId,
        nodeId: targetId,
        at: sceneStart + action.at,
        ...(action.fade !== undefined ? { fade: action.fade } : {}),
      });
    } else if (action.kind === "highlight") {
      const partId = action.partId ?? inlinePart;
      entries.push({
        kind: "highlight",
        sceneId: scene.id,
        beatId,
        nodeId: targetId,
        style: action.style,
        ...(partId ? { partId } : {}),
        at: sceneStart + action.at,
        duration: action.duration,
      });
    } else if (action.kind === "move") {
      entries.push({
        kind: "move",
        sceneId: scene.id,
        beatId,
        nodeId: targetId,
        ...(action.from ? { from: action.from } : {}),
        to: action.to,
        at: sceneStart + action.at,
        duration: action.duration,
      });
    } else {
      entries.push({
        kind: "tween",
        sceneId: scene.id,
        beatId,
        nodeId: targetId,
        property: action.property,
        ...(action.pivot ? { pivot: action.pivot } : {}),
        keyframes: action.keyframes.map((k) => ({ ...k, at: sceneStart + k.at })),
      });
    }
  }

  // 显式动作可能晚于旁白；场景时长取两者最大值。
  const end = (scene.animation?.actions ?? []).reduce((latest, action) => Math.max(latest, animationActionEnd(action, sceneStart)), sceneStart);
  return { entries, end };
}
