import { describe, expect, it } from "vitest";
import type { EditorField } from "@aniany/contracts";
import { boardRecipe, paragraphRecipe } from "@aniany/components";
import { checkEditorDefaults, checkEditorPresets } from "../../scripts/lib/editor-check";
import { componentRecipe, editorCatalog, editorProfiles, EXAMPLE_PROFILE_ID } from "../../scripts/lib/editor-catalog";
import { DEFAULT_PROFILE_ID } from "../../scripts/lib/editor-profile";
import { editorOptions } from "../../scripts/lib/editor-options";
import { EDITOR_MESSAGES } from "../../scripts/lib/editor-messages";

describe("组件编辑目录", () => {
  it("general 有 16 个 recipe 元数据", () => {
    const catalog = editorCatalog();
    expect(catalog.map((entry) => entry.type)).toEqual([
      "text",
      "equation",
      "steps",
      "procedure-step",
      "timeline",
      "compare",
      "diagram",
      "plot",
      "board",
      "annotation",
      "knowledge-card",
      "entry",
      "scenario",
      "flowchart",
      "geometry",
      "objects",
    ]);
    for (const entry of catalog) expect(entry.editor.fields.length).toBeGreaterThan(0);
  });

  it("每个 profile 的 type 唯一", () => {
    for (const profile of editorProfiles()) {
      const types = profile.components.map((entry) => entry.type);
      expect(new Set(types).size, profile.id).toBe(types.length);
    }
  });

  it("示例 profile 可编辑单车", () => {
    const examples = editorProfiles().find((profile) => profile.id === EXAMPLE_PROFILE_ID);
    expect(examples?.components.map((entry) => entry.type)).toEqual(["bicycle-diagram"]);
    expect(examples?.components[0]?.editor.titleKey).toBe("editor.bicycle.title");
  });

  it("同名 diagram 按 profile 区分", () => {
    const general = componentRecipe("general", "diagram");
    const circuit = componentRecipe("circuit", "diagram");
    expect(general).toBeDefined();
    expect(circuit).toBeDefined();
    expect(general).not.toBe(circuit);
  });

  it("defaults 全部通过 schema", () => {
    for (const profile of editorProfiles()) {
      for (const entry of profile.components) {
        expect(entry.defaultsValid, `${profile.id}/${entry.type}: ${entry.defaultsError ?? ""}`).toBe(true);
      }
    }
  });

  it("默认值 token 都可解析", () => {
    for (const profile of editorProfiles()) {
      for (const entry of profile.components) expect(entry.defaultsIssues, `${profile.id}/${entry.type}`).toEqual([]);
    }
  });

  it("presets 的 token 都可解析", () => {
    for (const profile of editorProfiles()) {
      for (const entry of profile.components) expect(entry.presetIssues, `${profile.id}/${entry.type}`).toEqual([]);
    }
  });

  it("preset 错误 token 能被发现", () => {
    const base = boardRecipe();
    const preset = base.editor!.presets![0]!;
    const recipe = {
      ...base,
      editor: {
        ...base.editor!,
        presets: [{ ...preset, props: { ...preset.props, colorToken: "ui.nope" } }],
      },
    };
    expect(checkEditorPresets(recipe).map((issue) => issue.path)).toEqual([`/${preset.id}/colorToken`]);
  });

  it("错误 token 能被检查器发现", () => {
    const base = paragraphRecipe();
    const recipe = {
      ...base,
      editor: { ...base.editor!, defaults: { ...base.editor!.defaults, colorToken: "ui.success" } },
    };
    expect(checkEditorDefaults(recipe).map((issue) => issue.path)).toEqual(["/colorToken"]);
  });

  it("token 选项按命名空间过滤", () => {
    const ui = editorOptions("design.color", ["ui"])!.map((option) => option.value);
    const chart = editorOptions("design.color", ["chart"])!.map((option) => option.value);
    expect(ui.every((token) => token.startsWith("ui."))).toBe(true);
    expect(chart.filter((token) => token.startsWith("ui."))).toEqual([]);
  });

  it("editor 消息键都有中文", () => {
    const keys = new Set<string>();
    const walk = (fields: readonly EditorField[]) => {
      for (const field of fields) {
        keys.add(field.labelKey);
        for (const option of field.options ?? []) if (option.labelKey) keys.add(option.labelKey);
        if (field.fields) walk(field.fields);
      }
    };
    for (const profile of editorProfiles()) {
      for (const entry of profile.components) {
        if (entry.editor.titleKey) keys.add(entry.editor.titleKey);
        for (const preset of entry.editor.presets ?? []) keys.add(preset.labelKey);
        walk(entry.editor.fields);
      }
    }
    for (const key of keys) expect(EDITOR_MESSAGES[key], key).toBeTypeOf("string");
  });

  it("目录可 JSON 序列化", () => {
    const profiles = editorProfiles();
    expect(JSON.parse(JSON.stringify(profiles))).toEqual(profiles);
  });

  it("缺省 profile 是 general", () => {
    expect(editorCatalog(DEFAULT_PROFILE_ID)).toEqual(editorCatalog());
  });
});
