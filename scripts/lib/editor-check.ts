import type { ComponentRecipe, EditorField, StyleNamespace } from "@aniany/contracts";
import { editorOptions } from "./editor-options";

/** 默认值里的 token / optionsRef 取值核对；schema 管类型，这里只管“名字在不在注册表里”。 */

export interface EditorIssue {
  path: string;
  message: string;
}

function at(value: unknown, path: string): unknown {
  return path
    .split("/")
    .slice(1)
    .reduce<unknown>((current, key) => {
      if (current === null || typeof current !== "object") return undefined;
      return (current as Record<string, unknown>)[key];
    }, value);
}

function refOf(field: EditorField): string | undefined {
  if (field.optionsRef) return field.optionsRef;
  if (field.control === "token") return field.tokenKind === "style" ? "design.style" : "design.color";
  return undefined;
}

function checkValue(
  field: EditorField,
  value: unknown,
  namespaces: readonly StyleNamespace[],
  path: string
): EditorIssue | undefined {
  if (typeof value !== "string") return undefined;
  const ref = refOf(field);
  const options = ref ? editorOptions(ref, namespaces) : field.options;
  if (!options) return undefined;
  if (options.some((option) => option.value === value)) return undefined;
  return { path, message: `${value} 不在 ${ref ?? "options"} 里` };
}

function checkFields(
  fields: readonly EditorField[],
  target: unknown,
  namespaces: readonly StyleNamespace[],
  prefix: string
): EditorIssue[] {
  const issues: EditorIssue[] = [];
  for (const field of fields) {
    const path = `${prefix}${field.path}`;
    if (field.fields) {
      const nested = at(target, field.path);
      if (Array.isArray(nested)) {
        for (const [index, item] of nested.entries()) {
          issues.push(...checkFields(field.fields, item, namespaces, `${path}/${index}`));
        }
      } else if (nested && typeof nested === "object") {
        issues.push(...checkFields(field.fields, nested, namespaces, path));
      }
      continue;
    }
    const issue = checkValue(field, at(target, field.path), namespaces, path);
    if (issue) issues.push(issue);
  }
  return issues;
}

export function checkEditorDefaults(recipe: ComponentRecipe): EditorIssue[] {
  const editor = recipe.editor;
  if (!editor?.defaults) return [];
  return checkFields(editor.fields, editor.defaults, recipe.styleNamespaces ?? [], "");
}

export function checkEditorPresets(recipe: ComponentRecipe): EditorIssue[] {
  const editor = recipe.editor;
  if (!editor?.presets) return [];
  return editor.presets.flatMap((preset) =>
    checkFields(editor.fields, preset.props, recipe.styleNamespaces ?? [], `/${preset.id}`)
  );
}
