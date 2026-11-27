import { useState } from "react";
import { PinIcon, PinOffIcon } from "lucide-react";
import { adapterFor } from "@aniany/debug-core";
import type { RunDetail, StageDetail, StageRunView } from "../types";
import type { SourceKind } from "../data/client";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { ErrorBox, KvGrid, Muted } from "./common";
import { CompileInspector } from "./compile-inspector";
import { GenericStage } from "./generic-stage";
import type { PlayerBundle } from "./player-view";
import { visualizerById } from "../visualizers";

export interface StageInitial {
  node?: string;
  panel?: string;
  time?: number;
  /** 溯源/搜索跳转：输出 JSON 展开到该路径。 */
  focusPath?: string;
}

const SKIP_REASON_LABEL: Record<string, string> = {
  cache: "命中缓存（复用已有产物）",
  "upstream-failure": "上游失败",
  resume: "沿用已有产物",
  seed: "种子产物",
};

/** 模型阶段的产物可以编辑或重调；确定性阶段现算时会被重算。 */
const MODEL_ARTIFACT_KINDS = new Set([
  "source-bundle",
  "knowledge-pack",
  "derivation-bundle",
  "figure-plan-bundle",
  "scenario-bundle",
  "flow-plan",
]);

export function StageView({
  current,
  stage,
  initial,
  readonly,
  source,
  pinned,
  onPin,
  onSelect,
  onPanel,
  onTime,
  onRerunFrom,
  onRecall,
  onError,
  onSaved,
  onJump,
  onOpenStage,
}: {
  current: RunDetail;
  stage: StageDetail;
  initial?: StageInitial;
  readonly?: boolean;
  source?: SourceKind;
  pinned?: boolean;
  onPin?(): void;
  onSelect(id: string | undefined): void;
  onPanel(panelId: string): void;
  onTime(ms: number): void;
  onRerunFrom(stageId: string): void;
  onRecall?(stageId: string): void;
  onError?(message: string): void;
  onSaved?(result: { contentHash: string; playableUpdated: boolean }): void;
  onJump?(stageId: string, path: string): void;
  onOpenStage?(stageId: string): void;
}) {
  const adapter = adapterFor(stage.envelope?.kind);
  const visualizer = visualizerById(adapter?.visualizer);
  const showVisual = visualizer?.available(stage) ?? false;
  const [selection, setSelection] = useState<string | undefined>(initial?.node);
  const [bundle, setBundle] = useState<PlayerBundle | null>(null);

  const handleSelect = (id: string | undefined): void => {
    setSelection(id);
    onSelect(id);
  };

  const inspector = (
    <>
      <StageHeader
        stage={stage}
        {...(readonly ? {} : { onRerun: () => onRerunFrom(stage.stageId) })}
        {...(!readonly && onRecall && stage.envelope && MODEL_ARTIFACT_KINDS.has(stage.envelope.kind)
          ? { onRecall: () => onRecall(stage.stageId) }
          : {})}
        {...(pinned !== undefined ? { pinned } : {})}
        {...(onPin ? { onPin } : {})}
      />
      {stage.stageRun.failure ? (
        <div className="my-2 rounded-lg border border-destructive/40 bg-destructive/5 p-2">
          <div className="mb-1 flex items-center gap-2">
            <span className="text-[11.5px] font-medium text-destructive">阶段失败</span>
            <Button size="sm" variant="outline" className="ml-auto h-6 text-[10.5px]" onClick={() => onRerunFrom(stage.stageId)}>
              从该阶段重跑
            </Button>
          </div>
          <ErrorBox>{JSON.stringify(stage.stageRun.failure, null, 2)}</ErrorBox>
        </div>
      ) : null}
      {stage.error ? <ErrorBox>{stage.error}</ErrorBox> : null}
      {stage.stageId === "compile" ? (
        bundle?.player ? (
          <CompileInspector
            current={current}
            stage={stage}
            bundle={bundle}
            selection={selection}
            onSelect={handleSelect}
            initialPanel={initial?.panel}
            onPanel={onPanel}
            {...(source ? { source } : {})}
            {...(onJump ? { onJump } : {})}
            {...(onOpenStage ? { onOpenStage } : {})}
          />
        ) : (
          <Muted>此阶段没有可播放的 compile 产物（可能失败或跳过）。</Muted>
        )
      ) : (
        <GenericStage
          stage={stage}
          current={current}
          readonly={readonly === true}
          {...(initial?.focusPath ? { focusPath: initial.focusPath } : {})}
          {...(onSaved ? { onSaved } : {})}
          {...(onError ? { onError } : {})}
          {...(onOpenStage ? { onOpenStage } : {})}
        />
      )}
    </>
  );

  if (!visualizer || !showVisual) {
    return <div className="h-full min-h-0 overflow-auto rounded-xl border border-border bg-card p-3 shadow-sm">{inspector}</div>;
  }

  const Visual = visualizer.Component;
  return (
    <ResizablePanelGroup direction="horizontal" autoSaveId="aniany.debugger.workbench" className="min-h-0">
      <ResizablePanel defaultSize={62} minSize={30} className="rounded-xl border bg-card p-2.5">
        <Visual
          current={current}
          stage={stage}
          selection={selection}
          onBundle={setBundle}
          onSelect={handleSelect}
          onTime={onTime}
          {...(initial ? { initial } : {})}
          {...(onError ? { onError } : {})}
        />
      </ResizablePanel>
      <ResizableHandle className="mx-0.5 w-1.5 bg-transparent hover:bg-border-strong data-[resize-handle-state=drag]:bg-border-strong" />
      <ResizablePanel defaultSize={38} minSize={24}>
        <div className="h-full min-h-0 overflow-auto rounded-xl border border-border bg-card p-3 shadow-sm">{inspector}</div>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

function StageHeader({
  stage,
  onRerun,
  onRecall,
  pinned,
  onPin,
}: {
  stage: StageDetail;
  onRerun?(): void;
  onRecall?(): void;
  pinned?: boolean;
  onPin?(): void;
}) {
  const run: StageRunView = stage.stageRun;
  const rows: Array<[string, string | number]> = [
    ["status", run.status],
    ["attempts", run.attempts],
    ["repairs", run.repairs],
    ["contract", run.contractVersion],
    ["implementation", run.implementationVersion ?? "-"],
    ["inputs", run.inputRefs.length],
    ["output", run.outputRef?.contentHash.slice(0, 12) ?? "-"],
    ["started", run.startedAt.replace("T", " ").slice(0, 19)],
  ];
  if (run.completedAt) rows.push(["completed", run.completedAt.replace("T", " ").slice(0, 19)]);
  if (run.skipReason) rows.push(["skipReason", SKIP_REASON_LABEL[run.skipReason] ?? run.skipReason]);
  if (run.cacheKey) rows.push(["cacheKey", run.cacheKey.slice(0, 16)]);
  if (run.skippedSourceStageRunId) rows.push(["sourceRun", run.skippedSourceStageRunId.slice(0, 8)]);
  if (stage.diskContentHash) {
    const same = run.outputRef?.contentHash === stage.diskContentHash;
    rows.push(["磁盘产物", same ? "一致" : "不同（现算改变了产物）"]);
  }
  return (
    <details className="my-1 rounded-md border border-border bg-muted/30 px-2 py-1">
      <summary className="flex cursor-pointer items-center gap-2 text-[11.5px] text-muted-foreground hover:text-foreground">
        <span>
          {stage.stageId} · {run.status} · {run.inputRefs.length} 输入{run.repairs > 0 ? ` · ${run.repairs} 次修复` : ""}
        </span>
        {onRecall || onRerun || onPin ? (
          <span className="ml-auto flex items-center gap-0.5">
            {onPin ? (
              <Button
                size="sm"
                variant="ghost"
                className={pinned ? "h-5 px-1 text-[10px] text-amber-600" : "h-5 px-1 text-[10px] text-muted-foreground"}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onPin();
                }}
                title={pinned ? "取消钉住" : "钉住产物，用于与当前阶段对比"}
              >
                {pinned ? <PinOffIcon className="size-3" /> : <PinIcon className="size-3" />}
              </Button>
            ) : null}
            {onRecall ? (
              <Button
                size="sm"
                variant="ghost"
                className="h-5 px-1 text-[10px] text-muted-foreground"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onRecall();
                }}
                title="只重调这个阶段的模型（会影响 token 消耗），新建一条运行"
              >
                重调模型
              </Button>
            ) : null}
            {onRerun ? (
              <Button
                size="sm"
                variant="ghost"
                className="h-5 px-1 text-[10px] text-muted-foreground"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onRerun();
                }}
                title="复用已有模型产物，从这个阶段起重算（新建一条运行）"
              >
                从此阶段重跑
              </Button>
            ) : null}
          </span>
        ) : null}
      </summary>
      <div className="mt-1.5">
        <KvGrid rows={rows} />
      </div>
    </details>
  );
}
