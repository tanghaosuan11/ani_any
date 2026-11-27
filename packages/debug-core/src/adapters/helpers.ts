import type { SummaryRow } from "@aniany/debug-contracts";
import type { RecordedChatCall, RecordedVisionCall, Recordings, Timing } from "@aniany/debug-contracts";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asArray(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

export function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function at(value: unknown, ...path: string[]): unknown {
  let current: unknown = value;
  for (const key of path) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
}

export function lengthOf(value: unknown): number | undefined {
  const array = asArray(value);
  return array ? array.length : undefined;
}

export function row(rows: SummaryRow[], label: string, value: string | number | undefined): void {
  if (value === undefined) return;
  rows.push({ label, value: String(value) });
}

export function claimRows(claims: unknown): string | undefined {
  const list = asArray(claims);
  if (!list) return undefined;
  const counts = new Map<string, number>();
  for (const claim of list) {
    const verification = asString(at(claim, "verification")) ?? "?";
    counts.set(verification, (counts.get(verification) ?? 0) + 1);
  }
  return [...counts.entries()].map(([key, value]) => `${key} ${value}`).join(" / ");
}

export function fallbackRows(payload: unknown): SummaryRow[] {
  const rows: SummaryRow[] = [];
  const array = asArray(payload);
  if (array) {
    row(rows, "条目", array.length);
    return rows;
  }
  if (isRecord(payload)) {
    row(rows, "顶层字段", Object.keys(payload).length);
    const count = Object.keys(payload).length;
    if (count > 0) row(rows, "字段", Object.keys(payload).slice(0, 8).join("、"));
  }
  return rows;
}

export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function record(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

export function joined(value: unknown): string {
  return list(value).map(text).filter(Boolean).join("，");
}

export type { RecordedChatCall, RecordedVisionCall, Recordings, Timing };
