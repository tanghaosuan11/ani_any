/** 组件编辑器元数据：纯数据，可 JSON 序列化，不参与内容哈希。 */

export type StyleNamespace = "ui" | "chart" | "symbol" | "interaction";
export type EditorTokenKind = "color" | "style" | "spacing" | "radius" | "stroke";

export type EditorControl =
  | "text"
  | "multiline"
  | "number"
  | "range"
  | "toggle"
  | "select"
  | "token"
  | "expression"
  | "plot-function"
  | "latex"
  | "point"
  | "points"
  | "list"
  | "object"
  | "readonly";

export interface EditorCondition {
  /** RFC 6901 JSON Pointer */
  path: string;
  equals?: unknown;
  oneOf?: unknown[];
  truthy?: boolean;
}

export interface EditorOption {
  value: string;
  /** 注册表生成的展示名（如 token 名）；静态选项用 labelKey。 */
  label?: string;
  labelKey?: string;
  preview?: { kind: "color"; value: string } | { kind: "text"; value: string };
}

export interface EditorField {
  /** 顶层字段用绝对 JSON Pointer；list/object 的 fields 相对当前项。 */
  path: string;
  /** 消息键；组件的绘制源码不写自然语言。 */
  labelKey: string;
  control: EditorControl;
  /** control = token 时使用；选项由 design registry 按 styleNamespaces 过滤。 */
  tokenKind?: EditorTokenKind;
  group?: string;
  description?: string;
  placeholder?: string;
  unit?: string;
  required?: boolean;
  advanced?: boolean;
  readOnly?: boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: EditorOption[];
  /** 服务端解析的选项源：design.color / design.style / design.textRole ... */
  optionsRef?: string;
  /** object 用 fields；原始类型数组用 itemControl。 */
  fields?: EditorField[];
  itemControl?: EditorControl;
  space?: "world" | "local" | "normalized";
  visibleWhen?: EditorCondition;
}

export interface EditorGroup {
  id: string;
  labelKey: string;
  collapsed?: boolean;
}

export interface EditorHandle {
  part: string;
  path: string;
  kind: "point" | "angle" | "radius" | "segment";
  axis?: "x" | "y" | "both";
  snap?: number;
}

export interface EditorPreset {
  id: string;
  labelKey: string;
  props: Record<string, unknown>;
}

export interface ComponentEditorSpec {
  version: "1";
  titleKey?: string;
  groups?: EditorGroup[];
  fields: EditorField[];
  handles?: EditorHandle[];
  presets?: EditorPreset[];
  defaults?: Record<string, unknown>;
}
