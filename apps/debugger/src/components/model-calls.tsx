import { mergeModelCalls, tokensOf, type ModelCallView } from "@aniany/debug-core";
import type { RunDetail } from "../types";
import { isRecord } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { KvGrid, LabeledJson, LabeledPre, Muted, SectionTitle } from "./common";

export function StageModelCalls({ current, stageId }: { current: RunDetail; stageId: string }) {
  const calls = mergeModelCalls(current.recordings, current.timing).filter(
    (call) => call.stage === stageId || (stageId === "source" && call.source === "vision")
  );
  return (
    <div>
      <SectionTitle>模型调用（{calls.length}）</SectionTitle>
      {calls.length === 0 ? <Muted>此阶段无模型调用（确定性阶段）。</Muted> : calls.map((call) => <ModelCallCard key={call.index} call={call} />)}
    </div>
  );
}

export function AllModelCalls({ current, onOpenStage }: { current: RunDetail; onOpenStage?(stageId: string): void }) {
  const calls = mergeModelCalls(current.recordings, current.timing);
  const tokens = tokensOf(calls);
  const timing = current.timing;
  return (
    <div>
      <h2 className="mb-2 text-sm font-semibold">模型调用（{calls.length}）</h2>
      {timing && (
        <KvGrid
          rows={[
            ["总耗时", `${(timing.totalMs / 1000).toFixed(1)}s`],
            ["模型调用", timing.modelCalls.length],
            ["tokens", `in ${tokens.input} / out ${tokens.output} / reasoning ${tokens.reasoning}`],
            ...(timing.routingMs !== undefined ? ([["routing", `${timing.routingMs}ms`]] as Array<[string, string | number]>) : []),
            ...(timing.pipelineMs !== undefined ? ([["pipeline", `${(timing.pipelineMs / 1000).toFixed(1)}s`]] as Array<[string, string | number]>) : []),
          ]}
        />
      )}
      {calls.length === 0 ? (
        <Muted>没有 recordings.json / timing.json，或这次运行没有模型调用。</Muted>
      ) : (
        calls.map((call) => <ModelCallCard key={call.index} call={call} {...(onOpenStage ? { onOpenStage } : {})} />)
      )}
    </div>
  );
}

function ModelCallCard({ call, onOpenStage }: { call: ModelCallView; onOpenStage?(stageId: string): void }) {
  const usage =
    call.usage !== undefined
      ? ` · in ${call.usage.inputTokens ?? "?"} / out ${call.usage.outputTokens ?? "?"}${
          call.usage.reasoningTokens !== undefined ? ` / reasoning ${call.usage.reasoningTokens}` : ""
        }`
      : "";
  const summary = `#${call.index} ${call.stage} · ${call.source}${call.ms !== undefined ? ` · ${call.ms}ms` : ""}${
    call.ok === false ? " · 失败" : ""
  }${usage}`;

  const request: Record<string, unknown> = isRecord(call.request) ? call.request : {};
  const result: Record<string, unknown> = isRecord(call.result) ? call.result : {};

  return (
    <details className="my-1.5 rounded-md border bg-secondary/40 px-2.5 py-2">
      <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">{summary}</summary>
      <div className="mt-2">
        <KvGrid
          rows={[
            ["stage", call.stage],
            ["source", call.source],
            ["model", typeof result.model === "string" ? result.model : "?"],
            ["ms", call.ms ?? "-"],
            ["ok", call.ok === false ? "否" : "是"],
          ]}
        />
        {onOpenStage && call.stage !== "unknown" ? (
          <div className="mt-1 flex justify-end">
            <Button size="sm" variant="ghost" className="h-5 px-1 text-[10px] text-muted-foreground" onClick={() => onOpenStage(call.stage)}>
              打开阶段
            </Button>
          </div>
        ) : null}
        {typeof request.system === "string" && request.system.length > 0 && <LabeledPre title="system" text={request.system} />}
        {typeof request.user === "string" && <LabeledPre title="user" text={request.user} />}
        {typeof request.prompt === "string" && <LabeledPre title="prompt" text={request.prompt} />}
        {typeof request.temperature === "number" && <LabeledPre title="temperature" text={String(request.temperature)} />}
        {request.schema !== undefined && <LabeledJson title="request.schema" value={request.schema} />}
        {typeof result.text === "string" && <LabeledPre title="result.text" text={result.text} />}
        {result.parsed !== undefined && <LabeledJson title="result.parsed" value={result.parsed} />}
      </div>
    </details>
  );
}
