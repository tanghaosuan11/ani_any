import { useEffect, useMemo, useRef, useState } from "react";
import type { Diagnostic } from "@aniany/contracts";
import { collapsible, filterNodes, flattenNodes, nodeId, shapeLabel, type NodeEntry } from "@aniany/debug-core";
import type { RunDetail, StageDetail } from "../types";
import type { SourceKind } from "../data/client";
import { isRecord, cn } from "@/lib/utils";
import { usePersistentState } from "@/lib/use-persistent-state";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Muted } from "./common";
import { DiagnosticsTable } from "./diagnostics";
import { InteractionsTab } from "./interactions-tab";
import { StageModelCalls } from "./model-calls";
import { NodeDetail } from "./node-detail";
import type { PlayerBundle } from "./player-view";
import { InputsBlock } from "./generic-stage";

function compileIssues(stage: StageDetail): Diagnostic[] {
  const payload = stage.envelope?.payload;
  const issues = isRecord(payload) ? payload.issues : undefined;
  return Array.isArray(issues) ? (issues as Diagnostic[]) : [];
}

export function CompileInspector({
  current,
  stage,
  bundle,
  selection,
  source,
  onSelect,
  initialPanel,
  onPanel,
  onJump,
  onOpenStage,
}: {
  current: RunDetail;
  stage: StageDetail;
  bundle: PlayerBundle;
  selection: string | undefined;
  source?: SourceKind;
  onSelect(id: string | undefined): void;
  initialPanel?: string;
  onPanel(panelId: string): void;
  onJump?(stageId: string, path: string): void;
  onOpenStage?(stageId: string): void;
}) {
  const { player } = bundle;
  const [panel, setPanel] = useState(initialPanel ?? "nodes");
  const engine = player.currentEngine;
  const issues = useMemo(() => compileIssues(stage), [stage]);
  const interactionCount = engine
    ? engine.reveals.length +
      engine.choices.length +
      engine.fills.length +
      engine.matches.length +
      engine.drags.length +
      engine.texts.length +
      engine.sliders.length
    : 0;
  const entries = useMemo(() => (engine ? flattenNodes([engine.scene, ...(engine.ui ? [engine.ui] : [])]) : []), [engine]);
  const byId = useMemo(() => {
    const map = new Map<string, NodeEntry>();
    for (const entry of entries) {
      const id = nodeId(entry.node);
      if (id && !map.has(id)) map.set(id, entry);
    }
    return map;
  }, [entries]);

  // 每个节点（含祖先组）最早出现的时刻：表格里直接看时序，不用逐个点开。
  const firstAt = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of engine?.document.timeline ?? []) {
      if (!("nodeId" in item) || !("at" in item) || typeof item.at !== "number") continue;
      const target = byId.get(item.nodeId);
      if (!target) continue;
      for (const entry of entries) {
        if (entry.path !== target.path && !target.path.startsWith(`${entry.path}.`)) continue;
        const previous = map.get(entry.path);
        if (previous === undefined || item.at < previous) map.set(entry.path, item.at);
      }
    }
    return map;
  }, [engine, byId, entries]);

  return (
    <Tabs
      value={panel}
      onValueChange={(value) => {
        setPanel(value);
        onPanel(value);
      }}
    >
      <TabsList className="sticky top-0 z-10 w-full bg-card">
        <TabsTrigger value="nodes">节点（{entries.length}）</TabsTrigger>
        <TabsTrigger value="issues">诊断（{issues.length}）</TabsTrigger>
        <TabsTrigger value="interactions">交互（{interactionCount}）</TabsTrigger>
        <TabsTrigger value="inputs">输入（{stage.inputs.length}）</TabsTrigger>
        <TabsTrigger value="models">模型</TabsTrigger>
      </TabsList>
      <TabsContent value="nodes" forceMount>
        <NodesTab
          bundle={bundle}
          entries={entries}
          byId={byId}
          firstAt={firstAt}
          selection={selection}
          onSelect={onSelect}
          runId={current.runId}
          {...(source ? { source } : {})}
          {...(onJump ? { onJump } : {})}
        />
      </TabsContent>
      <TabsContent value="issues" forceMount>
        <DiagnosticsTable
          items={issues}
          onPick={(ref) => {
            setPanel("nodes");
            onPanel("nodes");
            onSelect(ref);
          }}
        />
      </TabsContent>
      <TabsContent value="interactions" forceMount>
        <InteractionsTab player={player} onSelectNode={onSelect} />
      </TabsContent>
      <TabsContent value="inputs" forceMount>
        <InputsBlock inputs={stage.inputs} {...(onOpenStage ? { onOpen: onOpenStage } : {})} />
      </TabsContent>
      <TabsContent value="models" forceMount>
        <StageModelCalls current={current} stageId={stage.stageId} />
      </TabsContent>
    </Tabs>
  );
}

function NodesTab({
  bundle,
  entries,
  byId,
  firstAt,
  selection,
  onSelect,
  runId,
  source,
  onJump,
}: {
  bundle: PlayerBundle;
  entries: readonly NodeEntry[];
  byId: ReadonlyMap<string, NodeEntry>;
  firstAt: ReadonlyMap<string, number>;
  selection: string | undefined;
  onSelect(id: string | undefined): void;
  runId: string;
  source?: SourceKind;
  onJump?(stageId: string, path: string): void;
}) {
  const { player, overlay } = bundle;
  const engine = player.currentEngine;
  const [query, setQuery] = usePersistentState("aniany.debugger.nodes.query", "");
  const [onlyId, setOnlyId] = usePersistentState("aniany.debugger.nodes.onlyId", false);
  const [onlyVisible, setOnlyVisible] = usePersistentState("aniany.debugger.nodes.onlyVisible", false);
  const [showTransforms, setShowTransforms] = usePersistentState("aniany.debugger.nodes.showTransforms", false);
  const [collapsedList, setCollapsedList] = usePersistentState<string[]>("aniany.debugger.nodes.collapsed", []);
  const collapsed = useMemo(() => new Set(collapsedList), [collapsedList]);
  const [visibleTick, setVisibleTick] = useState(0);
  const rowsRef = useRef(new Map<string, HTMLTableRowElement>());
  const selectionRef = useRef(selection);
  selectionRef.current = selection;

  // "只看当前可见"开着时按帧刷新太频，500ms 一次足够跟上播放。
  useEffect(() => {
    if (!onlyVisible) return;
    const timer = setInterval(() => setVisibleTick((tick) => tick + 1), 500);
    return () => clearInterval(timer);
  }, [onlyVisible]);

  const visibleNow = useMemo(() => {
    const ids = new Set<string>();
    if (!engine) return ids;
    for (const [id, value] of engine.state().effectiveOpacities) if (value > 0.01) ids.add(id);
    return ids;
  }, [engine, visibleTick]);

  const list = useMemo(
    () =>
      filterNodes(
        entries,
        { query, onlyId, onlyVisible, transforms: showTransforms },
        collapsed,
        visibleNow
      ),
    [entries, query, onlyId, onlyVisible, showTransforms, collapsed, visibleNow]
  );

  useEffect(() => {
    if (!selection) return;
    rowsRef.current.get(selection)?.scrollIntoView({ block: "nearest" });
  }, [selection, list]);

  const toggleCollapsed = (path: string): void => {
    setCollapsedList((prev) => (prev.includes(path) ? prev.filter((item) => item !== path) : [...prev, path]));
  };

  const selectedEntry = selection ? byId.get(selection) : undefined;

  return (
    <div>
      <div className="mb-2 rounded-md border bg-secondary/40 p-2.5">
        {engine && selectedEntry ? (
          <NodeDetail
            engine={engine}
            entries={entries}
            entry={selectedEntry}
            runId={runId}
            seek={(time) => player.seekTo(time)}
            {...(source ? { source } : {})}
            {...(onJump ? { onJump } : {})}
          />
        ) : (
          <Muted>
            {selection
              ? `选中了 ${selection}，但它不在当前 compile 树里（可能来自上游阶段或已被过滤掉）`
              : "点画布上的元素，或点下面表格的一行。"}
          </Muted>
        )}
      </div>

      <div className="sticky top-9 z-10 mb-1 flex flex-wrap items-center gap-2 bg-card py-1.5 text-[11px] text-muted-foreground">
        <Input type="search" placeholder="搜索 id / kind / shape" value={query} onChange={(event) => setQuery(event.target.value)} className="h-7 min-w-36 flex-1 text-xs" />
        <FilterToggle label="只看有 id" checked={onlyId} onChange={setOnlyId} />
        <FilterToggle label="只看当前可见" checked={onlyVisible} onChange={setOnlyVisible} />
        <FilterToggle label="显示 transform" checked={showTransforms} onChange={setShowTransforms} />
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setCollapsedList([])}>
          全部展开
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs"
          onClick={() => setCollapsedList(entries.filter(collapsible).map((entry) => entry.path))}
        >
          全部折叠
        </Button>
      </div>

      <h3 className="text-xs uppercase tracking-wider text-muted-foreground mt-3.5 mb-1.5">
        内核节点（{list.length} / {entries.length}）
      </h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>id</TableHead>
            <TableHead>kind</TableHead>
            <TableHead>at</TableHead>
            <TableHead>可见</TableHead>
            <TableHead>shape</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.map((entry) => {
            const id = nodeId(entry.node);
            const at = firstAt.get(entry.path);
            const isCollapsible = collapsible(entry);
            return (
              <TableRow
                key={entry.path}
                ref={(row) => {
                  if (!id) return;
                  if (row) rowsRef.current.set(id, row);
                  else rowsRef.current.delete(id);
                }}
                data-state={id && selection === id ? "selected" : undefined}
                className={cn(id && "cursor-pointer")}
                onClick={() => id && onSelect(id)}
                onPointerEnter={() => id && overlay?.setSelection(selectionRef.current, id)}
                onPointerLeave={() => id && overlay?.setSelection(selectionRef.current)}
              >
                <TableCell className="font-mono text-[11px] text-muted-foreground">{id ?? ""}</TableCell>
                <TableCell>
                  <span className="inline-flex items-center" style={{ paddingLeft: `${entry.depth * 12}px` }}>
                    {isCollapsible ? (
                      <button
                        className="mr-0.5 min-w-4 cursor-pointer text-sky-400"
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleCollapsed(entry.path);
                        }}
                      >
                        {collapsed.has(entry.path) ? "▸" : "▾"}
                      </button>
                    ) : (
                      <span className="mr-0.5 inline-block w-4" />
                    )}
                    {entry.node.kind}
                  </span>
                </TableCell>
                <TableCell className="tabular-nums">{at === undefined ? "—" : `${(at / 1000).toFixed(1)}s`}</TableCell>
                <TableCell>
                  <span className={cn("inline-block size-1.5 rounded-full", id && visibleNow.has(id) ? "bg-emerald-400" : "bg-zinc-700")} />
                </TableCell>
                <TableCell>{shapeLabel(entry)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function FilterToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange(checked: boolean): void }) {
  return (
    <label className="flex cursor-pointer items-center gap-1 select-none">
      <Checkbox checked={checked} onCheckedChange={(value) => onChange(value === true)} className="size-3.5" />
      {label}
    </label>
  );
}
