export interface Change {
  path: string;
  kind: "added" | "removed" | "changed";
  before?: string;
  after?: string;
}

const LIMIT = 250;

function compact(value: unknown): string {
  if (value === undefined) return "-";
  if (typeof value === "string") return value.length > 160 ? `${value.slice(0, 160)}…` : value;
  try {
    const text = JSON.stringify(value);
    return text.length > 160 ? `${text.slice(0, 160)}…` : text;
  } catch {
    return String(value);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 结构 diff：只列出叶子级变化（新增/删除/改值），`playable` 长串单独走节点级 diff。 */
export function diffValues(before: unknown, after: unknown, path: string, out: Change[]): void {
  if (out.length >= LIMIT || before === after) return;
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) {
      if (key === "playable") continue;
      diffValues(before[key], after[key], path ? `${path}.${key}` : key, out);
    }
    return;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const length = Math.max(before.length, after.length);
    for (let i = 0; i < length; i++) diffValues(before[i], after[i], `${path}[${i}]`, out);
    return;
  }
  if (Array.isArray(before) || Array.isArray(after) || isPlainObject(before) || isPlainObject(after)) {
    out.push({ path: path || "(payload)", kind: "changed", before: compact(before), after: compact(after) });
    return;
  }
  out.push({
    path: path || "(payload)",
    kind: before === undefined ? "added" : after === undefined ? "removed" : "changed",
    before: compact(before),
    after: compact(after),
  });
}
