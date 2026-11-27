import type { SceneDocument } from "@aniany/contracts";
import type { EditorProfile } from "../../../scripts/lib/editor-catalog";
import { DEFAULT_PROFILE_ID } from "../../../scripts/lib/editor-profile";

/** 文档里出现过的组件类型（去重）；只用来挑 profile，不参与编译。 */
export function documentComponentTypes(document: SceneDocument): string[] {
  return [...new Set(document.scenes.flatMap((scene) => scene.nodes.map((node) => node.componentType)))];
}

/**
 * 导入文档时选 profile：当前 profile 全覆盖就留下；
 * 否则取覆盖最多的一個（并列优先 general），再退回当前。
 */
export function chooseProfile(
  profiles: readonly EditorProfile[],
  types: readonly string[],
  currentId: string
): EditorProfile | undefined {
  const coverage = (profile: EditorProfile) => types.filter((type) => profile.components.some((entry) => entry.type === type)).length;
  const current = profiles.find((profile) => profile.id === currentId);
  if (current && coverage(current) === types.length) return current;
  const best = [...profiles].sort((a, b) => {
    const diff = coverage(b) - coverage(a);
    if (diff !== 0) return diff;
    if (a.id === DEFAULT_PROFILE_ID) return -1;
    if (b.id === DEFAULT_PROFILE_ID) return 1;
    return 0;
  })[0];
  return best && coverage(best) > 0 ? best : current;
}
