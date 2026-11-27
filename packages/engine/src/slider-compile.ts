import {
  SliderInteractionPayloadSchema,
  SLIDER_FEATURE,
  SLIDER_KIND,
  SLIDER_SCHEMA_VERSION,
  type ComponentRecipe,
  type Diagnostic,
  type HitArea,
  type KernelNode,
  type ParametricCurve,
  type PlayableInteractionEnvelope,
  type SceneDocument,
} from "@aniany/contracts";
import { ctxFor } from "./expand";
import type { PlacedNode } from "./layout";
import type { Typesetter } from "./typeset";

/**
 * 场景级 slider → playable 信封 + 参数化几何。
 *
 * 目标节点按每个 frame 的 props 各展开一次，取其中 path 叶子的 d 作为一档；
 * 所有档的 path id 必须一致（否则无法逐档替换）。轨道放在目标节点下方，由节点位置推出。
 */

export interface SliderCompileInput {
  document: SceneDocument;
  recipes: readonly ComponentRecipe[];
  placements: Map<string, PlacedNode>;
  typeset?: Typesetter;
  wrapWidths: Map<string, number>;
  nodeWrapWidths: Map<string, number>;
}

export interface SliderCompileResult {
  interactions: PlayableInteractionEnvelope[];
  parametric: Record<string, ParametricCurve>;
  diagnostics: Diagnostic[];
}

function gatherPathData(node: KernelNode, out: string[], foreign: { found: boolean }): void {
  if (node.kind === "leaf") {
    if (node.shape.kind === "path") out.push(node.shape.d);
    else foreign.found = true;
    return;
  }
  if (node.kind === "group") {
    for (const child of node.children) gatherPathData(child, out, foreign);
    return;
  }
  gatherPathData(node.child, out, foreign);
}

/**
 * 参数化锚点：带 id 的 path 叶子，或「子树只有一条 path 且没有文字 / 图片」的组。
 * 刻度组带文字、轴组有多条 path，都不做锚点；plot 的 curve 组正好只有一条 path。
 */
function collectPaths(node: KernelNode, out: Map<string, string>): void {
  if (node.kind === "leaf") {
    if (node.id && node.shape.kind === "path") out.set(node.id, node.shape.d);
    return;
  }
  if (node.kind === "transform") {
    collectPaths(node.child, out);
    return;
  }
  for (const child of node.children) collectPaths(child, out);
  if (!node.id) return;
  const paths: string[] = [];
  const foreign = { found: false };
  gatherPathData(node, paths, foreign);
  if (paths.length === 1 && !foreign.found) out.set(node.id, paths[0]!);
}

export function compileSliders(input: SliderCompileInput): SliderCompileResult {
  const interactions: PlayableInteractionEnvelope[] = [];
  const parametric: Record<string, ParametricCurve> = {};
  const diagnostics: Diagnostic[] = [];
  const byType = new Map(input.recipes.map((recipe) => [recipe.type, recipe]));

  for (const scene of input.document.scenes) {
    for (const interaction of scene.interactions ?? []) {
      if (interaction.kind !== "slider") continue;
      if (!(interaction.min < interaction.max)) {
        diagnostics.push({
          code: "COMPILE_SLIDER_RANGE",
          severity: "error",
          message: `滑块 ${interaction.id} 的范围不合法：${interaction.min}..${interaction.max}`,
          targetRef: interaction.id,
        });
        continue;
      }
      const node = scene.nodes.find((candidate) => candidate.id === interaction.nodeId);
      const recipe = node ? byType.get(node.componentType) : undefined;
      const placed = input.placements.get(interaction.nodeId);
      if (!node || !recipe || !placed) {
        diagnostics.push({
          code: "COMPILE_SLIDER_NODE",
          severity: "error",
          message: `滑块 ${interaction.id} 找不到节点 / 组件 / 布局：${interaction.nodeId}`,
          targetRef: interaction.id,
        });
        continue;
      }

      const frames = [...interaction.frames].sort((a, b) => a.value - b.value);
      if (frames[0]!.value > interaction.min || frames[frames.length - 1]!.value < interaction.max) {
        diagnostics.push({
          code: "COMPILE_SLIDER_COVERAGE",
          severity: "error",
          message: `滑块 ${interaction.id} 的烘焙档没有覆盖 ${interaction.min}..${interaction.max}`,
          targetRef: interaction.id,
        });
        continue;
      }
      const wrap = input.nodeWrapWidths.get(`${scene.id}:${node.id}`) ?? input.wrapWidths.get(scene.id);
      const perFrame: Array<{ value: number; paths: Map<string, string> }> = [];
      let failed = false;
      for (const frame of frames) {
        let props: unknown;
        try {
          props = recipe.propsSchema.parse(frame.props);
        } catch (err) {
          diagnostics.push({
            code: "COMPILE_SLIDER_PROPS",
            severity: "error",
            message: `滑块 ${interaction.id} 的 ${frame.value} 档 props 不合法：${err instanceof Error ? err.message : String(err)}`,
            targetRef: interaction.id,
          });
          failed = true;
          break;
        }
        const subtree = recipe.expand(props, ctxFor(scene.id, node.id, input.typeset, undefined, wrap));
        const paths = new Map<string, string>();
        collectPaths(subtree, paths);
        if (paths.size === 0) {
          diagnostics.push({
            code: "COMPILE_SLIDER_GEOMETRY",
            severity: "error",
            message: `滑块 ${interaction.id} 的目标 ${node.componentType} 没有可替换的 path 叶子`,
            targetRef: interaction.id,
          });
          failed = true;
          break;
        }
        perFrame.push({ value: frame.value, paths });
      }
      if (failed || perFrame.length === 0) continue;

      const ids = [...perFrame[0]!.paths.keys()].filter((id) => perFrame.every((frame) => frame.paths.has(id))).sort();
      const familyOf = (id: string) => id.replace(/-\d+$/, "");
      const families = (frame: { paths: Map<string, string> }) => {
        const counts = new Map<string, number>();
        for (const id of frame.paths.keys()) counts.set(familyOf(id), (counts.get(familyOf(id)) ?? 0) + 1);
        return counts;
      };
      const counts = perFrame.map(families);
      const consistent =
        ids.length > 0 &&
        counts.every((map) => [...map.entries()].every(([family, count]) => (counts[0]!.get(family) ?? 0) === count));
      if (!consistent) {
        diagnostics.push({
          code: "COMPILE_SLIDER_FRAMES",
          severity: "error",
          message: `滑块 ${interaction.id} 的烘焙档 path 结构不一致，无法逐档替换`,
          targetRef: interaction.id,
        });
        continue;
      }
      for (const id of ids) {
        parametric[id] = {
          kind: "baked",
          parameter: interaction.parameter,
          samples: perFrame.map((frame) => ({ parameter: frame.value, path: frame.paths.get(id)! })),
        };
      }

      const step = interaction.step;
      const raw = interaction.value ?? (interaction.min + interaction.max) / 2;
      const value = Math.max(interaction.min, Math.min(interaction.max, step ? Math.round(raw / step) * step : raw));
      const track: HitArea = {
        x: placed.x,
        y: placed.y + placed.height + 16,
        width: Math.max(placed.width, 160),
        height: 44,
        space: "world",
      };
      const parsed = SliderInteractionPayloadSchema.safeParse({
        parameter: interaction.parameter,
        min: interaction.min,
        max: interaction.max,
        ...(step ? { step } : {}),
        value,
        targetNodeId: node.id,
        track,
      });
      if (!parsed.success) {
        diagnostics.push({ code: "COMPILE_SLIDER_INVALID", severity: "error", message: parsed.error.issues[0]?.message ?? "滑块不合法", targetRef: interaction.id });
        continue;
      }
      interactions.push({
        id: interaction.id,
        kind: SLIDER_KIND,
        schemaVersion: SLIDER_SCHEMA_VERSION,
        feature: SLIDER_FEATURE,
        payload: parsed.data,
      });
    }
  }

  return { interactions, parametric, diagnostics };
}
