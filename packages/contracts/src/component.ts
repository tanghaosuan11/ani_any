import type { AnySchema } from "./schema";
import type { ComponentEditorSpec, StyleNamespace } from "./component-editor";
import type { ComponentRecipe } from "./component-recipe";

/**
 * 组件清单（ComponentManifest）：给 Composition / Compile / Renderer。
 *
 * 一个 Capability 可由多个组件实现，Composition 按 targetProfile / 版本 / 优先级选择。
 *
 * propsSchema 是运行时 Schema（含校验逻辑），ComponentManifest 属运行时能力对象，
 * 不是可序列化数据 Artifact；用 TS 类型表达，不做 zod 校验。
 */
export interface ComponentManifest {
  type: string;
  version: string;
  propsSchema: AnySchema;
  measurementCapability: string;
  rendererCapabilities: string[];
  semanticCategory: string;
  /** 该组件实现的 Capability id 列表。 */
  implements: string[];
  /** 作者工具元数据；纯数据，不参与内容哈希。 */
  editor?: ComponentEditorSpec;
  /** 组件使用的 token 命名空间；用于 editor 选项过滤与 design checker。 */
  styleNamespaces?: readonly StyleNamespace[];
}

/**
 * 组件快照（ComponentSnapshot）：Composition / Compile 的输入之一。
 *
 * 与 CapabilitySnapshot 相对：CapabilitySnapshot 面向 Director（抽象能力），
 * ComponentSnapshot 面向 Composition/Compile（具体组件）。
 *
 * components 是 ComponentRecipe[]：Composition 按 recipe.implements 选组件，
 * Compile 用 recipe.expand 展开成内核（shape-kernel）。
 */
export interface ComponentSnapshot {
  schemaVersion: string;
  id: string;
  targetProfile: string;
  components: ComponentRecipe[];
  contentHash: string;
}
