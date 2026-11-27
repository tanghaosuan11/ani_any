import { useEffect, useMemo, useState } from "react";
import { PlaybackEngine } from "@aniany/runtime";
import { data } from "../data/client";
import type { StageDetail } from "../types";
import { flattenNodes, nodeId, type NodeEntry } from "@aniany/debug-core";
import { diffValues, type Change } from "@aniany/debug-core";
import { errorOf } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorBox, Muted, SectionTitle } from "./common";

interface NodeChange {
  id: string;
  fields: string[];
}

function firstAppearances(entries: readonly NodeEntry[], engine: PlaybackEngine): Map<string, number> {
  const byId = new Map<string, NodeEntry>();
  for (const entry of entries) {
    const id = nodeId(entry.node);
    if (id && !byId.has(id)) byId.set(id, entry);
  }
  const out = new Map<string, number>();
  for (const item of engine.document.timeline) {
    if (!("nodeId" in item) || !("at" in item) || typeof item.at !== "number") continue;
    const target = byId.get(item.nodeId);
    if (!target) continue;
    for (const entry of entries) {
      if (entry.path !== target.path && !target.path.startsWith(`${entry.path}.`)) continue;
      const previous = out.get(entry.path);
      if (previous === undefined || item.at < previous) out.set(entry.path, item.at);
    }
  }
  return out;
}

function nodeDiff(before: string, after: string): { added: string[]; removed: string[]; changed: NodeChange[] } | null {
  try {
    const engineA = new PlaybackEngine(before);
    const engineB = new PlaybackEngine(after);
    const entriesA = flattenNodes([engineA.scene, ...(engineA.ui ? [engineA.ui] : [])]);
    const entriesB = flattenNodes([engineB.scene, ...(engineB.ui ? [engineB.ui] : [])]);
    const atA = firstAppearances(entriesA, engineA);
    const atB = firstAppearances(entriesB, engineB);
    const mapA = new Map<string, NodeEntry>();
    for (const entry of entriesA) {
      const id = nodeId(entry.node);
      if (id && !mapA.has(id)) mapA.set(id, entry);
    }
    const mapB = new Map<string, NodeEntry>();
    for (const entry of entriesB) {
      const id = nodeId(entry.node);
      if (id && !mapB.has(id)) mapB.set(id, entry);
    }
    const added = [...mapB.keys()].filter((id) => !mapA.has(id));
    const removed = [...mapA.keys()].filter((id) => !mapB.has(id));
    const changed: NodeChange[] = [];
    for (const id of mapA.keys()) {
      const a = mapA.get(id);
      const b = mapB.get(id);
      if (!a || !b) continue;
      const fields: string[] = [];
      const atDiff = (atA.get(a.path) ?? -1) !== (atB.get(b.path) ?? -1);
      if (atDiff) fields.push(`at ${formatMs(atA.get(a.path))} → ${formatMs(atB.get(b.path))}`);
      if (a.node.kind !== b.node.kind) fields.push(`kind ${a.node.kind} → ${b.node.kind}`);
      if (a.node.kind === "leaf" && b.node.kind === "leaf" && a.node.shape.kind !== b.node.shape.kind) {
        fields.push(`shape ${a.node.shape.kind} → ${b.node.shape.kind}`);
      }
      if (fields.length > 0) changed.push({ id, fields });
    }
    return { added: added.slice(0, 60), removed: removed.slice(0, 60), changed: changed.slice(0, 60) };
  } catch {
    return null;
  }
}

function formatMs(ms: number | undefined): string {
  if (ms === undefined || ms < 0) return "从未出现";
  return `${(ms / 1000).toFixed(2)}s`;
}

/** 两个 run 的同一阶段：结构 diff（只列叶子变化）+ compile 的节点级 diff。 */
export function PayloadDiff({ a, b, stages }: { a: string; b: string; stages: Array<{ stageId: string; changed: boolean }> }): React.JSX.Element {
  const options = useMemo(() => stages.map((stage) => ({ id: stage.stageId, changed: stage.changed })), [stages]);
  const [stageId, setStageId] = useState(options.find((option) => option.changed)?.id ?? options[0]?.id ?? "");
  const [changes, setChanges] = useState<Change[]>([]);
  const [nodes, setNodes] = useState<{ added: string[]; removed: string[]; changed: NodeChange[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!stageId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const load = async (runId: string): Promise<StageDetail> => data.openStage(runId, stageId);
    void Promise.all([load(a), load(b)])
      .then(([before, after]) => {
        if (cancelled) return;
        const out: Change[] = [];
        diffValues(before.envelope?.payload, after.envelope?.payload, "", out);
        setChanges(out);
        const playableA = (before.envelope?.payload as { playable?: string } | undefined)?.playable;
        const playableB = (after.envelope?.payload as { playable?: string } | undefined)?.playable;
        setNodes(stageId === "compile" && playableA && playableB ? nodeDiff(playableA, playableB) : null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(errorOf(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [a, b, stageId]);

  return (
    <div>
      <SectionTitle>阶段内容 diff</SectionTitle>
      <div className="flex items-center gap-2">
        <Select value={stageId} onValueChange={setStageId}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="选择阶段" />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.id}
                {option.changed ? " · 有变化" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" variant="secondary" onClick={() => setStageId((current) => current)} disabled={loading}>
          重新取
        </Button>
      </div>
      {loading ? <Muted className="mt-2">取两个 run 的该阶段…</Muted> : null}
      {error ? <ErrorBox>{`取阶段失败：${error}`}</ErrorBox> : null}

      {!loading && !error ? (
        changes.length === 0 ? (
          <Muted className="mt-2">这个阶段的 payload 没有结构差异（playable 另见下面的节点 diff）。</Muted>
        ) : (
          <div className="mt-2 max-h-[42vh] overflow-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>path</TableHead>
                  <TableHead>before</TableHead>
                  <TableHead>after</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {changes.map((change, index) => (
                  <TableRow key={`${change.path}:${index}`}>
                    <TableCell className="font-mono text-[10.5px] whitespace-pre-wrap">{change.path}</TableCell>
                    <TableCell className="font-mono text-[10.5px] text-red-700">{change.kind === "added" ? "-" : (change.before ?? "-")}</TableCell>
                    <TableCell className="font-mono text-[10.5px] text-emerald-700">{change.kind === "removed" ? "-" : (change.after ?? "-")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )
      ) : null}

      {nodes ? (
        <div className="mt-3">
          <SectionTitle>
            节点 diff（新增 {nodes.added.length} / 删除 {nodes.removed.length} / 变化 {nodes.changed.length}）
          </SectionTitle>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-2 text-[11.5px]">
            <NodeList title="新增" ids={nodes.added} tone="text-emerald-700" />
            <NodeList title="删除" ids={nodes.removed} tone="text-red-700" />
            <div className="rounded-md border border-border bg-muted/30 p-2">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">变化</div>
              {nodes.changed.length === 0 ? <Muted>无</Muted> : null}
              {nodes.changed.map((item) => (
                <div key={item.id} className="truncate font-mono text-[10.5px]">
                  <span className="text-foreground">{item.id}</span>
                  <span className="ml-1 text-amber-700">{item.fields.join("；")}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function NodeList({ title, ids, tone }: { title: string; ids: string[]; tone: string }): React.JSX.Element {
  return (
    <div className="rounded-md border border-border bg-muted/30 p-2">
      <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">
        {title}（{ids.length}）
      </div>
      {ids.length === 0 ? <Muted>无</Muted> : null}
      {ids.map((id) => (
        <div key={id} className={`truncate font-mono text-[10.5px] ${tone}`}>
          {id}
        </div>
      ))}
    </div>
  );
}
