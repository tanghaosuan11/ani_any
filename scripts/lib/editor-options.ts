import type { EditorOption, StyleNamespace } from "@aniany/contracts";
import { TEXT_ROLES, TEXT_TOKEN_SIZE } from "@aniany/core";
import { THEME_TOKEN_PRESETS } from "@aniany/runtime";

/** 编辑器选项源：把 design registry 转成可序列化的选项；不在 recipe 里手写 token 列表。 */

const COLOR_PREFIXES = ["ui.paper.", "ui.ink.", "ui.line.", "ui.accent.", "ui.status.", "chart.", "symbol.", "interaction."];

/** token 前缀 → 命名空间；命名空间边界就是 token 名本身，不做隐式跨域。 */
const NAMESPACE_PREFIX: Record<StyleNamespace, string> = {
  ui: "ui.",
  chart: "chart.",
  symbol: "symbol.",
  interaction: "interaction.",
};

function allows(namespaces: readonly StyleNamespace[], token: string): boolean {
  return namespaces.some((namespace) => token.startsWith(NAMESPACE_PREFIX[namespace]));
}

function colorOptions(namespaces: readonly StyleNamespace[]): EditorOption[] {
  const tokens = THEME_TOKEN_PRESETS.classroom ?? {};
  return Object.entries(tokens)
    .filter(([token]) => COLOR_PREFIXES.some((prefix) => token.startsWith(prefix)))
    .filter(([token]) => allows(namespaces, token))
    .map(([token, value]) => ({ value: token, label: token, preview: { kind: "color" as const, value } }));
}

export function editorOptions(ref: string, namespaces: readonly StyleNamespace[]): EditorOption[] | undefined {
  switch (ref) {
    case "design.color":
      return colorOptions(namespaces);
    case "design.style":
      return namespaces.includes("ui")
        ? Object.keys(TEXT_TOKEN_SIZE).map((token) => ({
            value: token,
            label: token,
            preview: { kind: "text" as const, value: token },
          }))
        : [];
    case "design.textRole":
      return Object.keys(TEXT_ROLES).map((role) => ({ value: role, label: role }));
    default:
      return undefined;
  }
}
