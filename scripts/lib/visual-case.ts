import type { ComponentRecipe, ComponentSnapshot, SceneDocument } from "@aniany/contracts";
import { withComponentFingerprint } from "@aniany/components/fingerprint";

/**
 * 组件基线的一页夹具。设计系统提供工厂，组件作者只填「渲染什么」。
 *
 * 每个 recipe 一个文件放 `tests/visual/cases/`，文件名就是基线名；`pnpm visual` 自动发现。
 * 组件作者只需要 `recipeCase(...)` 一行；要多个节点或特殊版式时用 `defineVisualCase`。
 */

export type VisualAction =
  | { kind: "answer"; interactionId: string; options: string[] }
  | { kind: "parameter"; name: string; value: number }
  | { kind: "fill"; interactionId: string; value: string }
  | { kind: "fill-blanks"; interactionId: string; values: Record<string, string> }
  | { kind: "text"; interactionId: string; value: string }
  | { kind: "match"; interactionId: string; assignments: Record<string, string> }
  | { kind: "drag"; interactionId: string; assignments: Record<string, string> };

export interface VisualCase {
  name: string;
  document: SceneDocument;
  components: ComponentSnapshot;
  /** 这条基线覆盖的能力（`visual.*`）；覆盖率按它对齐 profile 的组件目录。 */
  capability?: string;
  /** 编译画布与截图尺寸；缺省 800×600，大组件可自带舞台尺寸。 */
  viewport?: { width: number; height: number };
  /** 截图前执行的交互动作（作答 / 改参数），用于锁定反馈与参数化状态。 */
  actions?: VisualAction[];
  /** 截图时刻（ms）；缺省取 60% 处。需要停在作答点（而非提交后）时使用。 */
  at?: number;
}

export interface VisualCaseNode {
  id: string;
  componentType: string;
  props: Record<string, unknown>;
}

export interface VisualCaseInput {
  name: string;
  /** 覆盖的能力；缺省取第一个节点的 recipe 声明的第一个 implements。 */
  capability?: string;
  nodes: VisualCaseNode[];
  /** 参与组件指纹的 recipe（换实现/换 props 合同会让基线失效）。 */
  recipes: ComponentRecipe[];
  /** 场景级交互（如 slider）；需要命中区 / 参数化几何的组件基线使用。 */
  interactions?: NonNullable<SceneDocument["scenes"][number]["interactions"]>;
  /** 截图前执行的交互动作。 */
  actions?: VisualAction[];
  /** 截图时刻（ms）；缺省取 60% 处。 */
  at?: number;
  /** 版式，缺省 center；图示类加 `contentFit: "fill"`，与真实领域包一致。 */
  layout?: Record<string, unknown>;
  theme?: string;
  narration?: string;
  viewport?: { width: number; height: number };
}

function snapshot(recipes: ComponentRecipe[]): ComponentSnapshot {
  return withComponentFingerprint({
    schemaVersion: "component-snapshot/1",
    id: "cs",
    targetProfile: "web",
    components: recipes,
  });
}

export function defineVisualCase(input: VisualCaseInput): VisualCase {
  const document: SceneDocument = {
    schemaVersion: "2.0",
    id: `visual-${input.name}`,
    language: "zh",
    theme: { id: input.theme ?? "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center", ...input.layout },
        nodes: input.nodes,
        beats: [{ id: "b1", narration: { text: input.narration ?? "组件基线" }, timeline: [] }],
        ...(input.interactions ? { interactions: input.interactions } : {}),
      },
    ],
  };
  const capability = input.capability ?? input.recipes[0]?.implements[0];
  return {
    name: input.name,
    document,
    components: snapshot(input.recipes),
    ...(capability ? { capability } : {}),
    ...(input.viewport ? { viewport: input.viewport } : {}),
    ...(input.actions ? { actions: input.actions } : {}),
    ...(input.at !== undefined ? { at: input.at } : {}),
  };
}

export interface RecipeCaseOptions {
  /** 覆盖的能力；缺省取 recipe 声明的第一个 implements。 */
  capability?: string;
  layout?: Record<string, unknown>;
  theme?: string;
  narration?: string;
  viewport?: { width: number; height: number };
  actions?: VisualAction[];
  /** 同页的其它节点（如题板旁的说明文字）。 */
  extraNodes?: VisualCaseNode[];
  /** 同页的其它 recipe（参与指纹）。 */
  extraRecipes?: ComponentRecipe[];
}

/** 单组件一条基线：最常见的形态。 */
export function recipeCase(name: string, recipe: ComponentRecipe, props: Record<string, unknown>, options: RecipeCaseOptions = {}): VisualCase {
  return defineVisualCase({
    name,
    ...(options.capability ? { capability: options.capability } : {}),
    nodes: [{ id: "n-1", componentType: recipe.type, props }, ...(options.extraNodes ?? [])],
    recipes: [recipe, ...(options.extraRecipes ?? [])],
    ...(options.layout ? { layout: options.layout } : {}),
    ...(options.theme ? { theme: options.theme } : {}),
    ...(options.narration ? { narration: options.narration } : {}),
    ...(options.viewport ? { viewport: options.viewport } : {}),
    ...(options.actions ? { actions: options.actions } : {}),
  });
}
