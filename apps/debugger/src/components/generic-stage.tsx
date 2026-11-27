import type { RunDetail, StageDetail, StageInputView } from "../types";
import { renderStageView } from "../views/registry";
import { Button } from "@/components/ui/button";
import { ErrorBox, KvGrid, Muted, SectionTitle } from "./common";
import { DiagnosticsTable } from "./diagnostics";
import { JsonTree } from "./json-tree";
import { StageModelCalls } from "./model-calls";
import { PayloadEditor } from "./payload-editor";
import { ViewBlockView } from "./view-blocks";

export function GenericStage({
  stage,
  current,
  focusPath,
  readonly,
  onSaved,
  onError,
  onOpenStage,
}: {
  stage: StageDetail;
  current: RunDetail;
  focusPath?: string;
  readonly?: boolean;
  onSaved?(result: { contentHash: string; playableUpdated: boolean }): void;
  onError?(message: string): void;
  onOpenStage?(stageId: string): void;
}) {
  return (
    <>
      {!stage.envelope ? (
        <Muted>此阶段没有产物（失败或跳过）。</Muted>
      ) : (
        <GenericStageBody
          stage={stage}
          profile={current.meta?.domain}
          runId={current.runId}
          readonly={readonly === true}
          {...(focusPath ? { focusPath } : {})}
          {...(onSaved ? { onSaved } : {})}
          {...(onError ? { onError } : {})}
        />
      )}
      <SectionTitle>输入（{stage.inputs.length}）</SectionTitle>
      <InputsBlock inputs={stage.inputs} {...(onOpenStage ? { onOpen: onOpenStage } : {})} />
      <StageModelCalls current={current} stageId={stage.stageId} />
    </>
  );
}

function GenericStageBody({
  stage,
  profile,
  runId,
  readonly,
  focusPath,
  onSaved,
  onError,
}: {
  stage: StageDetail;
  profile?: string;
  runId: string;
  readonly?: boolean;
  focusPath?: string;
  onSaved?(result: { contentHash: string; playableUpdated: boolean }): void;
  onError?(message: string): void;
}) {
  const view = renderStageView(stage);
  return (
    <>
      {view.summary.length > 0 && (
        <>
          <SectionTitle>摘要</SectionTitle>
          <div className="overflow-x-auto">
            <KvTable rows={view.summary} />
          </div>
        </>
      )}
      {view.blocks.map((block, index) => (
        <ViewBlockView key={index} block={block} profile={profile} />
      ))}
      <SectionTitle>诊断（{view.diagnostics.length}）</SectionTitle>
      <DiagnosticsTable items={view.diagnostics} />
      <PayloadEditor
        stage={stage}
        runId={runId}
        readOnly={readonly === true}
        {...(focusPath ? { focusPath } : {})}
        onSaved={onSaved ?? (() => undefined)}
        onError={onError ?? (() => undefined)}
      />
    </>
  );
}

function KvTable({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <table className="w-full caption-bottom text-sm">
      <thead>
        <tr className="border-b">
          <th className="h-9 px-2 text-left align-middle font-medium whitespace-nowrap text-muted-foreground">字段</th>
          <th className="h-9 px-2 text-left align-middle font-medium whitespace-nowrap text-muted-foreground">值</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label} className="border-b transition-colors hover:bg-muted/50">
            <td className="p-2 align-middle text-muted-foreground">{row.label}</td>
            <td className="p-2 align-middle whitespace-pre-wrap">{row.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function InputsBlock({ inputs, onOpen }: { inputs: StageInputView[]; onOpen?(stageId: string): void }) {
  if (inputs.length === 0) return <Muted>无上游产物（根阶段或依赖缺失）。</Muted>;
  return (
    <>
      {inputs.map((input) => (
        <details key={input.stageId} className="my-1">
          <summary className="flex cursor-pointer items-center gap-2 text-muted-foreground hover:text-foreground">
            <span>
              {input.stageId} · {input.envelope?.kind ?? "?"} · {input.envelope?.schemaVersion ?? "?"}
            </span>
            {onOpen ? (
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto h-5 px-1 text-[10px] text-muted-foreground"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onOpen(input.stageId);
                }}
              >
                打开阶段
              </Button>
            ) : null}
          </summary>
          {input.error && <ErrorBox>{input.error}</ErrorBox>}
          {input.envelope && (
            <div className="mt-1.5">
              <KvGrid
                rows={[
                  ["contentHash", input.ref.contentHash.slice(0, 12)],
                  ["contract", input.envelope.producer.contractVersion],
                  ["implementation", input.envelope.producer.implementationVersion],
                ]}
              />
              <JsonTree value={input.envelope.payload} openDepth={0} />
            </div>
          )}
        </details>
      ))}
    </>
  );
}
