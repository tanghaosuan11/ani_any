/**
 * 节点 ↔ beat 关联。
 *
 * 优先使用结构化的 `node.beatId`；缺省时兼容旧的 `n-<beatId>` 命名约定（历史数据 / 手写用例）。
 * 避免时间编排与相机各自解析 `n-<beatId>` 字符串。
 */
export function nodeBelongsToBeat(node: { id: string; beatId?: string }, beatId: string): boolean {
  return node.beatId !== undefined ? node.beatId === beatId : node.id === `n-${beatId}`;
}
