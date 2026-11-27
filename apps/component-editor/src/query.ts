export interface InitialQuery {
  profile?: string;
  type?: string;
  props?: Record<string, unknown>;
  error?: string;
}

/** Debugger 跳转时只传 profile + type + props；解析失败保留 type，让界面显示错误。 */
export function parseInitialQuery(search: string): InitialQuery {
  const params = new URLSearchParams(search);
  const profile = params.get("profile") ?? undefined;
  const type = params.get("type") ?? undefined;
  const raw = params.get("props");
  if (!raw) return { ...(profile ? { profile } : {}), ...(type ? { type } : {}) };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...(profile ? { profile } : {}), ...(type ? { type } : {}), error: "props 必须是 JSON 对象" };
    }
    return { ...(profile ? { profile } : {}), ...(type ? { type } : {}), props: parsed as Record<string, unknown> };
  } catch {
    return { ...(profile ? { profile } : {}), ...(type ? { type } : {}), error: "props 不是合法 JSON" };
  }
}
