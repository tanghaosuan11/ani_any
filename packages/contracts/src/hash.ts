import { createHash } from "node:crypto";

/** 内容寻址与稳定序列化；放在 contracts 的 `./hash` 子路径，authoring 不必依赖 pipeline。 */

function normalize(value: unknown): unknown {
  if (value === null) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "undefined") return "__undefined__";
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalize);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as object).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (typeof v === "function") continue;
      out[key] = normalize(v);
    }
    return out;
  }
  return String(value);
}

/** 稳定序列化：对象键按字典序排序，保证同值同串。 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(normalize(value));
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** 内容寻址哈希：只覆盖 payload，不含时间戳/审计字段。 */
export function contentHash(value: unknown): string {
  return sha256Hex(stableStringify(value));
}
