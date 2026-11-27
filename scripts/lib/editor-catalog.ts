import type { ComponentEditorSpec, ComponentRecipe, EditorField, EditorOption, StyleNamespace } from "@aniany/contracts";
import { bicycleRecipe } from "@aniany/components";
import { DOMAIN_PROFILES } from "@aniany/domains/profiles";
import { checkEditorDefaults, checkEditorPresets, type EditorIssue } from "./editor-check";
import { DEFAULT_PROFILE_ID } from "./editor-profile";
import { editorOptions } from "./editor-options";

/**
 * 组件目录按 profile 分组：同一个 `type` 在不同 profile 是不同 recipe
 * （电路 diagram 与关系图 diagram 都叫 diagram），不能只按 type 查。
 */

export { DEFAULT_PROFILE_ID };

/** 组件工作台自带的示例：不进入领域路由，只为没有 profile 的 recipe 提供编辑入口。 */
export const EXAMPLE_PROFILE_ID = "examples";
const EXAMPLE_RECIPES: readonly ComponentRecipe[] = [bicycleRecipe({ type: "bicycle-diagram" })];

export interface EditorCatalogEntry {
  type: string;
  version: string;
  styleNamespaces: readonly StyleNamespace[];
  editor: ComponentEditorSpec;
  options: Record<string, EditorOption[]>;
  defaultsValid: boolean;
  defaultsError?: string;
  defaultsIssues: EditorIssue[];
  presetIssues: EditorIssue[];
}

export interface EditorProfile {
  id: string;
  label: string;
  components: EditorCatalogEntry[];
}

function collectRefs(fields: readonly EditorField[], refs: Set<string>): void {
  for (const field of fields) {
    if (field.optionsRef) refs.add(field.optionsRef);
    if (field.control === "token") refs.add(field.tokenKind === "style" ? "design.style" : "design.color");
    if (field.fields) collectRefs(field.fields, refs);
  }
}

const optionCache = new Map<string, EditorOption[]>();

function cachedOptions(ref: string, namespaces: readonly StyleNamespace[]): EditorOption[] | undefined {
  const key = `${ref}|${namespaces.join(",")}`;
  const hit = optionCache.get(key);
  if (hit) return hit;
  const options = editorOptions(ref, namespaces);
  if (options) optionCache.set(key, options);
  return options;
}

function entryOf(recipe: ComponentRecipe): EditorCatalogEntry | undefined {
  if (!recipe.editor) return undefined;
  const namespaces = recipe.styleNamespaces ?? [];
  const refs = new Set<string>();
  collectRefs(recipe.editor.fields, refs);
  const options: Record<string, EditorOption[]> = {};
  for (const ref of refs) {
    const resolved = cachedOptions(ref, namespaces);
    if (resolved) options[ref] = resolved;
  }
  let defaultsValid = false;
  let defaultsError: string | undefined;
  try {
    recipe.propsSchema.parse(recipe.editor.defaults);
    defaultsValid = true;
  } catch (err) {
    defaultsError = err instanceof Error ? err.message : String(err);
  }
  return {
    type: recipe.type,
    version: recipe.version,
    styleNamespaces: namespaces,
    editor: recipe.editor,
    options,
    defaultsValid,
    ...(defaultsError ? { defaultsError } : {}),
    defaultsIssues: checkEditorDefaults(recipe),
    presetIssues: checkEditorPresets(recipe),
  };
}

let profiles: EditorProfile[] | undefined;

export function editorProfiles(): EditorProfile[] {
  profiles ??= [
    ...DOMAIN_PROFILES.map((profile) => ({
      id: profile.id,
      label: profile.label,
      components: profile.components.components
        .map(entryOf)
        .filter((entry): entry is EditorCatalogEntry => entry !== undefined),
    })),
    {
      id: EXAMPLE_PROFILE_ID,
      label: "组件示例",
      components: EXAMPLE_RECIPES.map(entryOf).filter((entry): entry is EditorCatalogEntry => entry !== undefined),
    },
  ];
  return profiles;
}

export function editorCatalog(profileId = DEFAULT_PROFILE_ID): EditorCatalogEntry[] {
  return editorProfiles().find((profile) => profile.id === profileId)?.components ?? [];
}

/** 文档里的节点只带 type：优先留在当前 profile，找不到再换一个有的。 */
export function profileForType(type: string, preferred = DEFAULT_PROFILE_ID): string | undefined {
  const all = editorProfiles();
  if (all.find((profile) => profile.id === preferred)?.components.some((entry) => entry.type === type)) return preferred;
  return all.find((profile) => profile.components.some((entry) => entry.type === type))?.id;
}

function recipesOf(profileId: string): readonly ComponentRecipe[] | undefined {
  if (profileId === EXAMPLE_PROFILE_ID) return EXAMPLE_RECIPES;
  return DOMAIN_PROFILES.find((profile) => profile.id === profileId)?.components.components;
}

export function componentRecipe(profileId: string, type: string): ComponentRecipe | undefined {
  return recipesOf(profileId)?.find((recipe) => recipe.type === type);
}

export function editorRecipes(profileId: string): readonly ComponentRecipe[] {
  return recipesOf(profileId) ?? [];
}

export function validateComponent(profileId: string, type: string, props: unknown): { ok: true } | { ok: false; error: string } {
  if (!recipesOf(profileId)) return { ok: false, error: `未知 profile：${profileId}` };
  const recipe = componentRecipe(profileId, type);
  if (!recipe) return { ok: false, error: `未知组件：${profileId}/${type}` };
  try {
    recipe.propsSchema.parse(props);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
