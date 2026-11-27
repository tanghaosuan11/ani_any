import { describe, expect, it } from "vitest";
import type { ComponentEditorSpec, ComponentRecipe, EditorField } from "@aniany/contracts";
import {
  annotationRecipe,
  boardRecipe,
  entryRecipe,
  equationRecipe,
  flowChartRecipe,
  geometryRecipe,
  knowledgeCardRecipe,
  objectsRecipe,
  paragraphRecipe,
  plotRecipe,
  relationDiagramRecipe,
  scenarioRecipe,
  stepsRecipe,
} from "@aniany/components";
import { editorOptions } from "../scripts/lib/editor-options";

const recipes: ComponentRecipe[] = [
  paragraphRecipe(),
  equationRecipe(),
  stepsRecipe(),
  plotRecipe(),
  boardRecipe(),
  annotationRecipe(),
  knowledgeCardRecipe(),
  scenarioRecipe(),
  flowChartRecipe(),
  geometryRecipe(),
  objectsRecipe(),
  relationDiagramRecipe({ type: "diagram" }),
  entryRecipe(),
];

function editorOf(recipe: ComponentRecipe): ComponentEditorSpec {
  if (!recipe.editor) throw new Error(`${recipe.type} 缺 editor`);
  return recipe.editor;
}

function resolvePointer(value: unknown, pointer: string): unknown {
  if (pointer === "") return value;
  return pointer
    .split("/")
    .slice(1)
    .reduce<unknown>((current, key) => {
      if (current === null || typeof current !== "object") return undefined;
      return (current as Record<string, unknown>)[key];
    }, value);
}

function walkFields(fields: EditorField[], visit: (field: EditorField) => void): void {
  for (const field of fields) {
    visit(field);
    if (field.fields) walkFields(field.fields, visit);
  }
}

describe("组件编辑器元数据", () => {
  it("defaults 通过 propsSchema", () => {
    for (const recipe of recipes) {
      expect(() => recipe.propsSchema.parse(editorOf(recipe).defaults), recipe.type).not.toThrow();
    }
  });

  it("presets 通过 schema", () => {
    for (const recipe of recipes) {
      for (const preset of editorOf(recipe).presets ?? []) {
        expect(() => recipe.propsSchema.parse(preset.props), `${recipe.type} ${preset.id}`).not.toThrow();
      }
    }
  });

  it("editor 可 JSON 序列化", () => {
    for (const recipe of recipes) {
      const editor = editorOf(recipe);
      expect(JSON.parse(JSON.stringify(editor)), recipe.type).toEqual(editor);
    }
  });

  it("必填字段路径可解析", () => {
    for (const recipe of recipes) {
      const editor = editorOf(recipe);
      for (const field of editor.fields) {
        if (!field.required) continue;
        expect(resolvePointer(editor.defaults, field.path), `${recipe.type} ${field.path}`).not.toBeUndefined();
      }
    }
  });

  it("列表项字段路径可解析", () => {
    for (const recipe of recipes) {
      const editor = editorOf(recipe);
      walkFields(editor.fields, (field) => {
        if (!field.fields || !field.path) return;
        const list = resolvePointer(editor.defaults, field.path);
        if (!Array.isArray(list) || list.length === 0) return;
        for (const child of field.fields) {
          expect(resolvePointer(list[0], child.path), `${recipe.type} ${field.path}${child.path}`).not.toBeUndefined();
        }
      });
    }
  });

  it("optionsRef 都能解析", () => {
    for (const recipe of recipes) {
      walkFields(editorOf(recipe).fields, (field) => {
        if (!field.optionsRef) return;
        const options = editorOptions(field.optionsRef, recipe.styleNamespaces ?? []);
        expect(options, `${recipe.type} ${field.optionsRef}`).toBeDefined();
        expect(options!.length, `${recipe.type} ${field.optionsRef}`).toBeGreaterThan(0);
      });
    }
  });

  it("token 字段有可解析选项", () => {
    for (const recipe of recipes) {
      walkFields(editorOf(recipe).fields, (field) => {
        if (field.control !== "token") return;
        const ref = field.tokenKind === "style" ? "design.style" : "design.color";
        const options = editorOptions(ref, recipe.styleNamespaces ?? []);
        expect(options, `${recipe.type} ${field.path}`).toBeDefined();
        expect(options!.length, `${recipe.type} ${field.path}`).toBeGreaterThan(0);
      });
    }
  });

  it("styleNamespaces 非空", () => {
    for (const recipe of recipes) {
      expect(recipe.styleNamespaces?.length, recipe.type).toBeGreaterThan(0);
    }
  });
});
