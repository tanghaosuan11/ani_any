import type { AnySchema, ComponentRecipe } from "@aniany/contracts";

export interface DefineComponentSpec extends Omit<ComponentRecipe, "propsSchema"> {
  /** zod 或任意带 parse 的 schema；同时用于 compile 校验与编辑器。 */
  props: AnySchema;
}

/** 统一入口：props schema 只写一次，recipe 与 editor 元数据一起定义。 */
export function defineComponent(spec: DefineComponentSpec): ComponentRecipe {
  const { props, ...rest } = spec;
  return { ...rest, propsSchema: props };
}
