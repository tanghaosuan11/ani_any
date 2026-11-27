export const DEFAULT_COMPONENT_EDITOR_ORIGIN = "http://127.0.0.1:3457";

declare global {
  interface Window {
    /** 服务端按环境注入；缺省用默认端口。 */
    __ANIANY_COMPONENT_EDITOR__?: string;
  }
}

export function componentEditorOrigin(): string {
  const injected = typeof window === "undefined" ? undefined : window.__ANIANY_COMPONENT_EDITOR__;
  return injected && injected.length > 0 ? injected : DEFAULT_COMPONENT_EDITOR_ORIGIN;
}

/** 只传 profile + type + props；编辑器自己补默认值、自己校验，调试器不认编辑器内部结构。 */
export function componentEditorHref(origin: string, type: string, props: unknown, profile?: string): string {
  const base = origin.replace(/\/+$/, "");
  const params = new URLSearchParams({ type, props: JSON.stringify(props ?? {}) });
  if (profile) params.set("profile", profile);
  return `${base}/?${params.toString()}`;
}
