/** 设计规则审计：在 playable 上做可计算的那几条检查，供 `pnpm design-check` 与单测共用。 */
import { choicePayload, revealPayload, type AnyPlayableDocument, type HitArea, type KernelNode } from "@aniany/contracts";
import {
  HIT_AREA_MIN,
  LINE_CHARS_MAX,
  STROKE_WIDTH_MIN,
  TEXT_LINES_MAX,
  TEXT_TOKEN_SIZE,
  TOKEN_ALIASES,
  TYPE_SCALE,
  measureText,
} from "@aniany/core";
import { decodePlayable } from "@aniany/runtime";

export type RuleId = "R1" | "R6" | "R7" | "R8" | "R9";

export interface Violation {
  rule: RuleId;
  lesson: string;
  nodeId?: string;
  /** 实测值；R1 是折算后的汉字宽度。 */
  value: number;
  limit: number;
  detail: string;
}

export interface LessonStats {
  textNodes: number;
  maxLineChars: number;
  blocks: number;
  maxBlockLines: number;
}

export interface LessonAudit {
  lesson: string;
  stats: LessonStats;
  violations: Violation[];
}

/** 行节点 id 形如 `…:n-beat-1#line-2`；去掉行号得到文本块 id。 */
const blockIdOf = (nodeId: string) => nodeId.replace(/#line-\d+$/, "");

const round1 = (n: number) => Math.round(n * 10) / 10;

function fontSizeOf(style: { token?: string; fontSize?: number } | undefined): number {
  if (typeof style?.fontSize === "number" && style.fontSize > 0) return style.fontSize;
  const token = style?.token;
  return (token ? TEXT_TOKEN_SIZE[token] : undefined) ?? TYPE_SCALE.body;
}

/** 文本宽度折算成「汉字宽度」：西文 0.6em、空格 0.224em，所以不能按字数算。 */
function charWidths(text: string, fontSize: number): number {
  return measureText(text, { fontSize }).width / fontSize;
}

function walk(node: KernelNode, visit: (node: KernelNode) => void): void {
  visit(node);
  if (node.kind === "group") for (const child of node.children) walk(child, visit);
  else if (node.kind === "transform") walk(node.child, visit);
}

/** 强调色预算：同屏只允许一种 accent 家族（语义色 / 浅底不计）。 */
const ACCENT_TOKENS = new Set(["ui.accent.base", "ui.accent.highlight", "ui.status.warn"]);

function accentViolations(lesson: string, doc: AnyPlayableDocument, out: Violation[]): void {
  const root = doc.scene.root;
  if (root.kind !== "group") return;
  const scenes = root.children.filter((child) => child.kind === "group" && child.id?.startsWith("scene:"));
  const groups = scenes.length > 0 ? scenes : [{ kind: "group" as const, children: root.children }];
  for (const group of groups) {
    const accents = new Set<string>();
    walk(group, (node) => {
      if (node.kind !== "leaf" || node.id?.includes(":__choice:")) return;
      for (const paint of node.paint) {
        const canonical = TOKEN_ALIASES[paint.token] ?? paint.token;
        if (ACCENT_TOKENS.has(canonical)) accents.add(canonical);
      }
    });
    if (accents.size <= 1) continue;
    out.push({
      rule: "R6",
      lesson,
      value: accents.size,
      limit: 1,
      detail: `同屏强调色 ${accents.size} 种：${[...accents].join("、")}`,
    });
  }
}

function hitAreaViolations(lesson: string, doc: AnyPlayableDocument, out: Violation[]): void {
  const checks: Array<{ id: string; area: HitArea; where: string }> = [];
  if (doc.schemaVersion === "playable/2") {
    for (const interaction of doc.interactions ?? []) {
      const areas = interaction.hitAreas;
      if (!areas) continue;
      checks.push(
        { id: interaction.id, area: areas.trigger, where: "trigger" },
        ...areas.targets.map((area, index) => ({ id: interaction.id, area, where: `targets[${index}]` }))
      );
    }
  } else {
    for (const envelope of doc.interactions ?? []) {
      const choice = choicePayload(envelope);
      if (choice) {
        for (const option of choice.options) checks.push({ id: envelope.id, area: option.hitArea, where: `option.${option.id}` });
        continue;
      }
      const payload = revealPayload(envelope);
      if (!payload?.hitAreas) continue;
      checks.push(
        { id: envelope.id, area: payload.hitAreas.trigger, where: "trigger" },
        ...payload.hitAreas.targets.map((area, index) => ({ id: envelope.id, area, where: `targets[${index}]` }))
      );
    }
  }

  for (const { id, area, where } of checks) {
    if (area.space !== "screen") continue;
    const short = Math.min(area.width, area.height);
    if (short >= HIT_AREA_MIN) continue;
    out.push({
      rule: "R8",
      lesson,
      nodeId: `${id}.${where}`,
      value: Math.round(short),
      limit: HIT_AREA_MIN,
      detail: `命中区短边 ${Math.round(short)}px，手指点不中`,
    });
  }
}

export function auditPlayable(lesson: string, playable: string): LessonAudit {
  const doc = decodePlayable(playable);
  const violations: Violation[] = [];

  const lines: Array<{ blockId: string; nodeId: string; chars: number }> = [];
  let textNodes = 0;

  walk(doc.scene.root, (node) => {
    if (node.kind !== "leaf") return;
    if (node.shape.kind === "text") {
      const text = node.shape.runs.map((run) => run.text).join("");
      if (text.trim().length === 0) return;
      textNodes++;
      const chars = charWidths(text, fontSizeOf(node.shape.style));
      const nodeId = node.id ?? `#${textNodes}`;
      lines.push({ blockId: blockIdOf(nodeId), nodeId, chars });
    }
    for (const paint of node.paint) {
      if (paint.kind !== "stroke") continue;
      const width = paint.width ?? 2;
      if (width < STROKE_WIDTH_MIN) {
        violations.push({
          rule: "R7",
          lesson,
          nodeId: node.id,
          value: width,
          limit: STROKE_WIDTH_MIN,
          detail: `描边 ${width}px，示意图线太细`,
        });
      }
    }
  });

  const blockLines = new Map<string, number>();
  for (const line of lines) {
    blockLines.set(line.blockId, (blockLines.get(line.blockId) ?? 0) + 1);
    if (line.chars > LINE_CHARS_MAX) {
      violations.push({
        rule: "R1",
        lesson,
        nodeId: line.nodeId,
        value: round1(line.chars),
        limit: LINE_CHARS_MAX,
        detail: `一行 ${round1(line.chars)} 个汉字宽，超出行长上限`,
      });
    }
  }

  for (const [blockId, count] of blockLines) {
    if (count <= TEXT_LINES_MAX) continue;
    violations.push({
      rule: "R9",
      lesson,
      nodeId: blockId,
      value: count,
      limit: TEXT_LINES_MAX,
      detail: `文本块 ${count} 行，超过单块行数上限`,
    });
  }

  hitAreaViolations(lesson, doc, violations);
  accentViolations(lesson, doc, violations);

  const maxLineChars = lines.reduce((max, line) => Math.max(max, line.chars), 0);
  const maxBlockLines = [...blockLines.values()].reduce((max, n) => Math.max(max, n), 0);

  return {
    lesson,
    stats: { textNodes, maxLineChars: round1(maxLineChars), blocks: blockLines.size, maxBlockLines },
    violations,
  };
}
