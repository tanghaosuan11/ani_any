/**
 * 合同校验 Schema 的最小接口。
 *
 * 框架（pipeline / 各阶段）只依赖这个接口，不直接依赖具体校验库（如 zod），
 * 保证「阶段只见合同，不见实现」。任何实现了 `parse`（校验失败抛错）的校验器都可作为 Schema。
 *
 * 具体产物 Schema 用 zod 实现，zod 的 `ZodType<T>` 结构上满足本接口。
 */
export interface Schema<T> {
  parse(input: unknown): T;
}

/** 任意类型的 Schema，用于 `propsSchema`、`domainInput` 等尚未细化的合同端口。 */
export type AnySchema = Schema<unknown>;
