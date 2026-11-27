/** 跨阶段引用只认语义 ID；纯函数阶段重跑必须产出相同 ID，不引入随机 UUID / 时间戳。 */

// 只校验长度；语义由引用上下文决定，不用 `semantic_` / `scene_` 前缀推断。
export function isSemanticId(id: string): boolean {
  return typeof id === "string" && id.length > 0 && id.length <= 512;
}

export function assertSemanticId(id: string, label = "id"): void {
  if (!isSemanticId(id)) {
    throw new Error(`CONTRACT_INVALID_ID: ${label} 不是合法的语义 ID（空串或超长）`);
  }
}
