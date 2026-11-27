import { useId, useMemo } from "react";
import type { ComponentsBlock, GraphBlock, ScenarioBlock, ViewBlock } from "../views/types";
import { componentEditorHref, componentEditorOrigin } from "../lib/component-editor-link";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { KvGrid, Muted, PreBlock, SectionTitle } from "./common";

export function ViewBlockView({ block, profile }: { block: ViewBlock; profile?: string }) {
  return (
    <div>
      <SectionTitle>{block.title}</SectionTitle>
      {block.kind === "table" && <TableBlockView headers={block.headers} rows={block.rows} />}
      {block.kind === "list" && (
        <ul className="my-1 list-disc pl-5 text-xs leading-7">
          {block.items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      )}
      {block.kind === "cards" && <CardsBlockView cards={block.cards} />}
      {block.kind === "graph" && <GraphBlockView block={block} />}
      {block.kind === "scenario" && <ScenarioBlockView block={block} />}
      {block.kind === "components" && <ComponentsBlockView block={block} profile={profile} />}
    </div>
  );
}

function TableBlockView({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {headers.map((header) => (
            <TableHead key={header}>{header}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((cells, index) => (
          <TableRow key={index}>
            {cells.map((cell, cellIndex) => (
              <TableCell key={cellIndex} className="whitespace-pre-wrap">
                {cell}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function ComponentsBlockView({ block, profile }: { block: ComponentsBlock; profile?: string }) {
  if (block.items.length === 0) return <Muted>没有组件节点。</Muted>;
  const origin = componentEditorOrigin();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {["scene", "id", "componentType", "region", "props", ""].map((header, index) => (
            <TableHead key={index}>{header}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {block.items.map((item, index) => {
          const props = JSON.stringify(item.props ?? {});
          return (
            <TableRow key={`${item.sceneId ?? "ui"}-${item.id}-${index}`}>
              <TableCell>{item.sceneId ?? "ui"}</TableCell>
              <TableCell className="font-mono">{item.id}</TableCell>
              <TableCell className="font-mono">{item.componentType}</TableCell>
              <TableCell>{item.region ?? ""}</TableCell>
              <TableCell className="max-w-[220px] truncate" title={props}>
                {props.slice(0, 120)}
              </TableCell>
              <TableCell>
                <Button asChild variant="ghost" size="sm" className="h-5 px-1 text-[10px]">
                  <a href={componentEditorHref(origin, item.componentType, item.props, profile)} target="_blank" rel="noreferrer">
                    在编辑器打开
                  </a>
                </Button>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function CardsBlockView({ cards }: { cards: Array<{ title: string; rows: Array<{ label: string; value: string }>; body?: string }> }) {
  return (
    <div className="flex flex-col gap-2">
      {cards.map((card, index) => (
        <Card key={index} className="gap-3 py-3">
          <CardHeader className="px-3">
            <CardTitle className="text-[13px]">{card.title}</CardTitle>
          </CardHeader>
          <CardContent className="px-3">
            <KvGrid rows={card.rows.map((row) => [row.label, row.value])} />
            {card.body && (
              <details className="my-1">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">说明</summary>
                <PreBlock text={card.body} />
              </details>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/* ---- 图（figure-plan / flow-plan） ---- */

interface GraphPosition {
  x: number;
  y: number;
}

const NODE_WIDTH = 170;
const NODE_HEIGHT = 50;
const GAP_X = 26;
const GAP_Y = 62;
const PAD = 24;

function levelsOf(block: GraphBlock): Map<string, number> {
  const ids = new Set(block.nodes.map((node) => node.id));
  const incoming = new Map<string, string[]>();
  for (const edge of block.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) continue;
    const list = incoming.get(edge.to) ?? [];
    list.push(edge.from);
    incoming.set(edge.to, list);
  }
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const levelOf = (id: string): number => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const parents = incoming.get(id) ?? [];
    const level = parents.length === 0 ? 0 : Math.max(...parents.map((parent) => levelOf(parent) + 1));
    visiting.delete(id);
    memo.set(id, level);
    return level;
  };
  const levels = new Map<string, number>();
  for (const node of block.nodes) levels.set(node.id, levelOf(node.id));
  return levels;
}

function wrapLabel(text: string, width: number, maxLines: number): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length === 0) return [""];
  const lines: string[] = [];
  for (let index = 0; index < clean.length && lines.length < maxLines; index += width) {
    lines.push(clean.slice(index, index + width));
  }
  if (clean.length > width * maxLines) {
    const last = lines[maxLines - 1] ?? "";
    lines[maxLines - 1] = `${last.slice(0, Math.max(0, width - 1))}…`;
  }
  return lines;
}

function kindClass(kind: string | undefined): string {
  if (!kind) return "kind-default";
  return /^[a-z0-9_-]+$/i.test(kind) ? `kind-${kind.toLowerCase()}` : "kind-default";
}

function GraphBlockView({ block }: { block: GraphBlock }) {
  const markerId = `debugger-arrow-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const layout = useMemo(() => {
    const nodes = block.nodes.filter((node) => node.id.length > 0);
    if (nodes.length === 0) return undefined;
    const levels = levelsOf({ ...block, nodes });
    const byLevel = new Map<number, typeof nodes>();
    for (const node of nodes) {
      const level = levels.get(node.id) ?? 0;
      byLevel.set(level, [...(byLevel.get(level) ?? []), node]);
    }
    const maxLevel = Math.max(...byLevel.keys());
    const maxCount = Math.max(...[...byLevel.values()].map((row) => row.length));
    const width = maxCount * NODE_WIDTH + Math.max(0, maxCount - 1) * GAP_X + PAD * 2;
    const height = (maxLevel + 1) * (NODE_HEIGHT + GAP_Y) + PAD * 2;
    const positions = new Map<string, GraphPosition>();
    for (const [level, row] of [...byLevel.entries()].sort((a, b) => a[0] - b[0])) {
      const rowWidth = row.length * NODE_WIDTH + Math.max(0, row.length - 1) * GAP_X;
      const start = (width - rowWidth) / 2;
      row.forEach((node, index) => {
        positions.set(node.id, { x: start + index * (NODE_WIDTH + GAP_X), y: PAD + level * (NODE_HEIGHT + GAP_Y) });
      });
    }
    return { nodes, positions, width, height };
  }, [block]);

  if (!layout) return <Muted>空图。</Muted>;
  const { nodes, positions, width, height } = layout;

  return (
    <div className="my-1.5 overflow-auto rounded-md border bg-muted/50 p-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="debugger-graph" role="img">
        <defs>
          <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="graph-arrow" />
          </marker>
        </defs>
        {block.edges.map((edge, index) => {
          const from = positions.get(edge.from);
          const to = positions.get(edge.to);
          if (!from || !to) return null;
          const x1 = from.x + NODE_WIDTH / 2;
          const y1 = from.y + NODE_HEIGHT;
          const x2 = to.x + NODE_WIDTH / 2;
          const y2 = to.y;
          const bend = Math.max(26, Math.abs(y2 - y1) * 0.4);
          return (
            <g key={index}>
              <path d={`M ${x1} ${y1} C ${x1} ${y1 + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}`} className="graph-edge" markerEnd={`url(#${markerId})`} />
              {edge.label && (
                <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 4} className="graph-edge-label" textAnchor="middle">
                  {edge.label.length > 18 ? `${edge.label.slice(0, 18)}…` : edge.label}
                </text>
              )}
            </g>
          );
        })}
        {nodes.map((node) => {
          const position = positions.get(node.id);
          if (!position) return null;
          const lines = wrapLabel(node.label, 16, 2);
          const startY = position.y + NODE_HEIGHT / 2 - (lines.length - 1) * 8;
          return (
            <g key={node.id} className={`graph-node ${kindClass(node.kind)}`}>
              <title>{node.label}</title>
              <rect x={position.x} y={position.y} width={NODE_WIDTH} height={NODE_HEIGHT} rx="8" />
              {lines.map((line, index) => (
                <text key={index} x={position.x + NODE_WIDTH / 2} y={startY + index * 16} textAnchor="middle" dominantBaseline="middle">
                  {line}
                </text>
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ---- 情景面板（scenario） ---- */

function toneClass(tone: string | undefined): string {
  return tone && /^[a-z]+$/.test(tone) ? `tone-${tone}` : "tone-neutral";
}

function ScenarioBlockView({ block }: { block: ScenarioBlock }) {
  return (
    <div className="my-1.5 rounded-md border bg-muted/50 p-2.5">
      <div className="flex items-start gap-3 overflow-x-auto">
        {block.columns.map((column, columnIndex) => (
          <div key={columnIndex} className="flex min-w-[150px] flex-col gap-1.5">
            {column.title && <div className="text-[11px] uppercase tracking-wider text-sky-300">{column.title}</div>}
            {column.entities.map((entity) => (
              <div key={entity.id} className={cn("scenario-entity rounded-md border border-border-strong bg-card px-2 py-1.5", toneClass(entity.tone))}>
                <div className="text-xs">{entity.label}</div>
                {entity.kind && <div className="mt-0.5 text-[11px] text-muted-foreground">{entity.kind}</div>}
                {entity.members && entity.members.length > 0 && (
                  <div className="mt-0.5 text-[11px] text-muted-foreground">{entity.members.map((member) => `· ${member}`).join(" ")}</div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>

      {block.relations.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-xs leading-7 text-muted-foreground">
          {block.relations.map((relation, index) => (
            <li key={index} className={relation.blocked ? "line-through text-red-600" : undefined}>
              {relation.from} {relation.blocked ? "⊣" : "→"} {relation.to}
              {relation.label ? `（${relation.label}）` : ""}
            </li>
          ))}
        </ul>
      )}
      {block.tags.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {block.tags.map((tag, index) => (
            <span key={index} className={cn("scenario-tag rounded-full border border-border-strong px-1.5 py-0.5 text-[11px] text-muted-foreground", toneClass(tag.tone))}>
              {tag.entity}：{tag.text}
            </span>
          ))}
        </div>
      )}
      {block.marks.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {block.marks.map((mark, index) => (
            <span
              key={index}
              className={cn(
                "rounded-full border border-border-strong px-1.5 py-0.5 text-[11px]",
                mark.kind === "tick" ? "text-emerald-700" : "text-red-600"
              )}
            >
              {mark.entity} {mark.kind === "tick" ? "✓" : "✗"}
            </span>
          ))}
        </div>
      )}
      {block.reveal.length > 0 && (
        <div className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          {block.reveal.map((group, index) => (
            <div key={index}>
              第 {index + 1} 批：{group.join("、")}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
