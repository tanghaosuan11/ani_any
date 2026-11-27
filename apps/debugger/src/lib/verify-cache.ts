import type { FixtureVerifySummary } from "@aniany/debug-contracts";

const KEY = "aniany.debugger.verify.v1";

export interface StoredVerify {
  at: string;
  summary: FixtureVerifySummary;
}

function isSummary(value: unknown): value is FixtureVerifySummary {
  if (!value || typeof value !== "object") return false;
  const summary = value as Partial<FixtureVerifySummary>;
  return typeof summary.total === "number" && Array.isArray(summary.results);
}

export function readVerify(): StoredVerify | undefined {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return undefined;
    const value = JSON.parse(raw) as { at?: unknown; summary?: unknown };
    if (typeof value.at !== "string" || !isSummary(value.summary)) return undefined;
    return { at: value.at, summary: value.summary };
  } catch {
    return undefined;
  }
}

export function writeVerify(stored: StoredVerify): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // 存储满了/被禁用时不影响验证结果本身。
  }
}
