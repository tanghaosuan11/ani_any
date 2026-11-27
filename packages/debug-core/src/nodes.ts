import type { KernelNode } from "@aniany/contracts";

/** 内核树扁平化后的节点；`path` 用子下标拼成，kernel 节点不一定有 id，不能拿 id 当 key。 */
export interface NodeEntry {
  node: KernelNode;
  path: string;
  depth: number;
  parentId?: string;
}

export function nodeId(node: KernelNode): string | undefined {
  if (node.kind === "transform") return node.child.kind === "transform" ? undefined : node.child.id;
  return node.id;
}

export function flattenNodes(roots: KernelNode[]): NodeEntry[] {
  const out: NodeEntry[] = [];
  const walk = (node: KernelNode, path: string, depth: number, parentId: string | undefined): void => {
    const entry: NodeEntry = { node, path, depth, ...(parentId ? { parentId } : {}) };
    out.push(entry);
    if (node.kind === "transform") {
      walk(node.child, `${path}.0`, depth + 1, nodeId(node) ?? parentId);
      return;
    }
    if (node.kind === "group") {
      const id = node.id ?? parentId;
      node.children.forEach((child, index) => walk(child, `${path}.${index}`, depth + 1, id));
    }
  };
  roots.forEach((root, index) => walk(root, String(index), 0, undefined));
  return out;
}

/** 从根到该节点的祖先链（不含自身），按深度升序。 */
export function ancestorsOf(entries: readonly NodeEntry[], path: string): NodeEntry[] {
  return entries.filter((entry) => path.startsWith(`${entry.path}.`)).sort((a, b) => a.depth - b.depth);
}

export interface NodeFilter {
  query?: string;
  onlyId?: boolean;
  onlyVisible?: boolean;
  /** 默认隐藏 transform 包装：它们只有矩阵，没有独立几何，是表格噪音。 */
  transforms?: boolean;
}

export function shapeLabel(entry: NodeEntry): string {
  return entry.node.kind === "leaf" ? entry.node.shape.kind : entry.node.kind;
}

export function matchesQuery(entry: NodeEntry, query: string): boolean {
  const text = `${nodeId(entry.node) ?? ""} ${entry.node.kind} ${shapeLabel(entry)}`.toLowerCase();
  return text.includes(query.toLowerCase());
}

export function hasCollapsedAncestor(path: string, collapsed: ReadonlySet<string>): boolean {
  for (const prefix of collapsed) if (path.startsWith(`${prefix}.`)) return true;
  return false;
}

export function filterNodes(
  entries: readonly NodeEntry[],
  filter: NodeFilter,
  collapsed: ReadonlySet<string>,
  visible: ReadonlySet<string>
): NodeEntry[] {
  const query = filter.query?.trim() ?? "";
  return entries.filter((entry) => {
    if (filter.transforms !== true && entry.node.kind === "transform") return false;
    if (filter.onlyId && !nodeId(entry.node)) return false;
    if (filter.onlyVisible) {
      const id = nodeId(entry.node);
      if (!id || !visible.has(id)) return false;
    }
    if (query) return matchesQuery(entry, query);
    return !hasCollapsedAncestor(entry.path, collapsed);
  });
}

export function collapsible(entry: NodeEntry): boolean {
  return entry.node.kind === "transform" || (entry.node.kind === "group" && entry.node.children.length > 0);
}
