import type { ZodType } from "zod";

export interface SummaryRow {
  label: string;
  value: string;
}

export interface TableBlock {
  kind: "table";
  title: string;
  headers: string[];
  rows: string[][];
}

export interface CardsBlock {
  kind: "cards";
  title: string;
  cards: Array<{ title: string; rows: SummaryRow[]; body?: string }>;
}

export interface ListBlock {
  kind: "list";
  title: string;
  items: string[];
}

export interface GraphNodeView {
  id: string;
  label: string;
  kind?: string;
}

export interface GraphEdgeView {
  from: string;
  to: string;
  label?: string;
  kind?: string;
}

export interface GraphBlock {
  kind: "graph";
  title: string;
  nodes: GraphNodeView[];
  edges: GraphEdgeView[];
}

export interface ScenarioEntityView {
  id: string;
  label: string;
  kind?: string;
  tone?: string;
  members?: string[];
}

export interface ScenarioColumnView {
  title?: string;
  entities: ScenarioEntityView[];
}

export interface ScenarioBlock {
  kind: "scenario";
  title: string;
  columns: ScenarioColumnView[];
  relations: Array<{ from: string; to: string; label?: string; blocked?: boolean }>;
  tags: Array<{ entity: string; text: string; tone?: string }>;
  marks: Array<{ entity: string; kind: string }>;
  reveal: string[][];
}

export interface ComponentItemView {
  id: string;
  componentType: string;
  props: unknown;
  sceneId?: string;
  region?: string;
}

/** 组件节点：渲染成表格 + 打开组件编辑器的动作。 */
export interface ComponentsBlock {
  kind: "components";
  title: string;
  items: ComponentItemView[];
}

export type ViewBlock = TableBlock | CardsBlock | ListBlock | GraphBlock | ScenarioBlock | ComponentsBlock;

export interface DiffChange {
  path: string;
  kind: "added" | "removed" | "changed";
  before?: unknown;
  after?: unknown;
}

export interface DiffView {
  changes: DiffChange[];
  truncated?: boolean;
}

export interface FieldSpec {
  path: string;
  label: string;
  kind: "string" | "number" | "enum" | "json";
  options?: string[];
}

export interface TraceContext {
  nodeId?: string;
  semanticRef?: string;
  beatId?: string;
  contentStepRef?: string;
  claimIds?: string[];
  evidenceRefs?: string[];
}

export interface TraceContribution {
  text: string;
  path?: string;
  next?: Partial<TraceContext>;
  /** 只用来传递 next，不在步骤列表里显示。 */
  silent?: boolean;
}

export interface ArtifactKindAdapter<T = unknown> {
  kind: string;
  schema: ZodType<T>;
  summary(payload: T): SummaryRow[];
  blocks(payload: T): ViewBlock[];
  /** blocks/summary 对坏 payload 也安全（用容错读取）：schema 校验失败时仍渲染。 */
  tolerant?: boolean;
  diff?(before: T, after: T): DiffView | undefined;
  trace?(payload: T, ctx: TraceContext): TraceContribution[] | undefined;
  edit?: { whole?: boolean; patchable?: FieldSpec[] };
  visualizer?: string;
  capabilities?: { model?: boolean; cacheable?: boolean; gate?: boolean };
}
