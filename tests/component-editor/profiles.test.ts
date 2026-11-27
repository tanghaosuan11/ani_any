import { describe, expect, it } from "vitest";
import type { SceneDocument } from "@aniany/contracts";
import { chooseProfile, documentComponentTypes } from "../../apps/component-editor/src/profiles";
import type { EditorProfile } from "../../scripts/lib/editor-catalog";

function profileOf(id: string, types: string[]): EditorProfile {
  return {
    id,
    label: id,
    components: types.map((type) => ({ type }) as EditorProfile["components"][number]),
  };
}

const profiles = [profileOf("circuit", ["text", "diagram"]), profileOf("general", ["text", "steps", "diagram"])];

function docOf(types: string[]): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "doc",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: types.map((componentType, index) => ({ id: `n${index}`, componentType, props: {} })),
        beats: [{ id: "b1", narration: { text: "x" } }],
      },
    ],
  };
}

describe("导入文档选 profile", () => {
  it("列出去重后的组件类型", () => {
    expect(documentComponentTypes(docOf(["text", "steps", "text"]))).toEqual(["text", "steps"]);
  });

  it("当前 profile 全覆盖就保留", () => {
    expect(chooseProfile(profiles, ["text", "diagram"], "circuit")?.id).toBe("circuit");
  });

  it("覆盖不全时换覆盖最多的", () => {
    expect(chooseProfile(profiles, ["text", "steps"], "circuit")?.id).toBe("general");
  });

  it("并列时优先 general", () => {
    expect(chooseProfile(profiles, ["text"], "circuit")?.id).toBe("circuit");
    const tied = [profileOf("mechanics", ["text"]), profileOf("general", ["text"])];
    expect(chooseProfile(tied, ["text"], "circuit")?.id).toBe("general");
  });
});
