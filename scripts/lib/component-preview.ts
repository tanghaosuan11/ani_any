import { SceneDocumentSchema, type CompiledArtifact, type CompileSettings, type SceneDocument } from "@aniany/contracts";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "@aniany/engine";
import { withComponentFingerprint } from "@aniany/components/fingerprint";
import type { ComponentRecipe } from "@aniany/contracts";
import { componentRecipe, editorRecipes, validateComponent } from "./editor-catalog";

export interface PreviewResult {
  ok: boolean;
  playable?: string;
  issues?: CompiledArtifact["issues"];
  error?: string;
}

const VIEWPORT = { width: 1280, height: 720 };

function settingsFor(id: string, recipes: readonly ComponentRecipe[]): CompileSettings {
  return {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components: withComponentFingerprint({
      schemaVersion: "component-snapshot/1",
      id,
      targetProfile: "web",
      components: [...recipes],
    }),
    limits: {},
    viewport: VIEWPORT,
  };
}

function compile(document: SceneDocument, recipes: readonly ComponentRecipe[]): PreviewResult {
  try {
    const artifact = compileDocument(document, settingsFor(document.id, recipes));
    return { ok: artifact.ok, playable: artifact.playable, issues: artifact.issues };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function documentFor(type: string, props: Record<string, unknown>): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: `preview-${type}`,
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n-1", componentType: type, props }],
        beats: [{ id: "b1", narration: { text: "组件预览" } }],
      },
    ],
  };
}

export function previewComponent(profileId: string, type: string, props: unknown): PreviewResult {
  const recipe = componentRecipe(profileId, type);
  if (!recipe) return { ok: false, error: `未知组件：${profileId}/${type}` };
  const validation = validateComponent(profileId, type, props);
  if (!validation.ok) return { ok: false, error: validation.error };
  return compile(documentFor(type, props as Record<string, unknown>), [recipe]);
}

/** 真实文档：用该 profile 的组件快照编译，多节点/多幕都走同一条 compile。 */
export function previewDocument(profileId: string, input: unknown): PreviewResult {
  const recipes = editorRecipes(profileId);
  if (recipes.length === 0) return { ok: false, error: `未知 profile：${profileId}` };
  const parsed = SceneDocumentSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join(".") || "document";
    return { ok: false, error: `${path}: ${issue?.message ?? "文档不合法"}` };
  }
  return compile(parsed.data, recipes);
}
