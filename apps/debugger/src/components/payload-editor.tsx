import { useEffect, useMemo, useState } from "react";
import { adapterFor, diffValues, type Change } from "@aniany/debug-core";
import type { ArtifactDiffResult, EditHistoryEntry, FieldSpec } from "@aniany/debug-contracts";
import {
  DerivationBundleSchema,
  FigurePlanBundleSchema,
  FlowPlanBundleSchema,
  KnowledgePackSchema,
  ScenarioBundleSchema,
  SourceBundleSchema,
} from "@aniany/contracts";
import { data } from "../data/client";
import type { EditPayloadResponse, StageDetail, StageImpact } from "../types";
import { errorOf } from "@/lib/utils";
import { expandPattern, setPatternAt } from "@/lib/json-path";
import { Button } from "@/components/ui/button";
import { ChangeTable } from "./change-table";
import { ErrorBox, Muted, SectionTitle } from "./common";
import { JsonTree } from "./json-tree";

interface SchemaLike {
  safeParse(value: unknown):
    | { success: true; data: unknown }
    | { success: false; error: { issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }> } };
}

const EDITABLE_SCHEMAS: Record<string, SchemaLike> = {
  "source-bundle": SourceBundleSchema,
  "knowledge-pack": KnowledgePackSchema,
  "derivation-bundle": DerivationBundleSchema,
  "figure-plan-bundle": FigurePlanBundleSchema,
  "scenario-bundle": ScenarioBundleSchema,
  "flow-plan": FlowPlanBundleSchema,
};

export function PayloadEditor({
  stage,
  runId,
  readOnly,
  focusPath,
  onSaved,
  onError,
}: {
  stage: StageDetail;
  runId: string;
  readOnly?: boolean;
  focusPath?: string;
  onSaved(result: { contentHash: string; playableUpdated: boolean }): void;
  onError(message: string): void;
}) {
  const envelope = stage.envelope;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [outcome, setOutcome] = useState<EditPayloadResponse | null>(null);
  const [impact, setImpact] = useState<StageImpact | null>(null);
  const [history, setHistory] = useState<EditHistoryEntry[]>([]);
  const [historyDiff, setHistoryDiff] = useState<{ index: number; result?: ArtifactDiffResult; error?: string } | null>(null);

  const schema = envelope ? EDITABLE_SCHEMAS[envelope.kind] : undefined;
  const patchable = (envelope ? adapterFor(envelope.kind)?.edit?.patchable : undefined) ?? [];

  useEffect(() => {
    if (!schema || readOnly) return;
    let cancelled = false;
    void data.impact(runId, stage.stageId)
      .then((value) => {
        if (!cancelled) setImpact(value);
      })
      .catch(() => {
        if (!cancelled) setImpact(null);
      });
    return () => {
      cancelled = true;
    };
  }, [runId, stage.stageId, schema, readOnly]);

  useEffect(() => {
    if (!schema || readOnly) return;
    let cancelled = false;
    void data
      .stageHistory(runId, stage.stageId)
      .then((entries) => {
        if (!cancelled) setHistory(entries);
      })
      .catch(() => {
        if (!cancelled) setHistory([]);
      });
    return () => {
      cancelled = true;
    };
  }, [runId, stage.stageId, schema, readOnly, stage.ref?.contentHash, impact?.editCount]);

  const check = useMemo((): { value: unknown; issues: string[]; jsonError?: string } => {
    if (!editing) return { value: undefined, issues: [] };
    try {
      const value = JSON.parse(text) as unknown;
      if (!schema) return { value, issues: [] };
      const result = schema.safeParse(value);
      return result.success
        ? { value, issues: [] }
        : {
            value,
            issues: result.error.issues.slice(0, 8).map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`),
          };
    } catch (error) {
      return { value: undefined, issues: [], jsonError: errorOf(error) };
    }
  }, [editing, text, schema]);

  const draftDiff = useMemo((): Change[] | undefined => {
    if (!editing || check.value === undefined || !envelope) return undefined;
    const changes: Change[] = [];
    diffValues(envelope.payload, check.value, "", changes);
    return changes;
  }, [editing, check.value, envelope]);

  if (!envelope) return null;

  const start = (): void => {
    setText(JSON.stringify(envelope.payload, null, 2));
    setOutcome(null);
    setEditing(true);
  };

  const applyField = (next: unknown): void => {
    setText(JSON.stringify(next, null, 2));
  };

  const save = async (force: boolean): Promise<void> => {
    if (check.jsonError) return;
    setSaving(true);
    setOutcome(null);
    try {
      const result = await data.editPayload(runId, stage.stageId, check.value, force);
      if (!result.ok) {
        setOutcome(result);
        return;
      }
      setEditing(false);
      setImpact((prev) => (prev ? { ...prev, editCount: prev.editCount + 1 } : prev));
      onSaved(result);
    } catch (error) {
      const message = errorOf(error);
      setOutcome({ ok: false, error: message });
      onError(`保存产物失败：${message}`);
    } finally {
      setSaving(false);
    }
  };

  const revert = async (): Promise<void> => {
    setReverting(true);
    try {
      const result = await data.revertPayload(runId, stage.stageId);
      if (!result.ok) {
        onError(result.error);
        return;
      }
      setImpact((prev) => (prev ? { ...prev, editCount: Math.max(0, prev.editCount - 1) } : prev));
      onSaved(result);
    } catch (error) {
      onError(`撤销失败：${errorOf(error)}`);
    } finally {
      setReverting(false);
    }
  };

  const revertTo = async (index: number): Promise<void> => {
    setReverting(true);
    try {
      const result = await data.revertTo(runId, stage.stageId, index);
      if (!result.ok) {
        onError(result.error);
        return;
      }
      onSaved(result);
    } catch (error) {
      onError(`回滚失败：${errorOf(error)}`);
    } finally {
      setReverting(false);
    }
  };

  const toggleHistoryDiff = async (index: number, entry: EditHistoryEntry): Promise<void> => {
    if (historyDiff?.index === index) {
      setHistoryDiff(null);
      return;
    }
    setHistoryDiff({ index });
    try {
      const result = await data.artifactDiff({
        aRunId: runId,
        aRef: { contentHash: entry.before },
        bRunId: runId,
        bRef: { contentHash: entry.after },
      });
      setHistoryDiff({ index, result });
    } catch (error) {
      setHistoryDiff({ index, error: errorOf(error) });
    }
  };

  if (!editing) {
    return (
      <div>
        <div className="flex items-center gap-2">
          <SectionTitle>输出 JSON</SectionTitle>
          {schema && !readOnly && impact && impact.editCount > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto h-6 text-[10.5px] text-muted-foreground"
              disabled={reverting}
              onClick={() => void revert()}
              title="把该阶段恢复到上一次编辑前的产物"
            >
              {reverting ? "撤销中…" : "撤销上次编辑"}
            </Button>
          ) : null}
          {schema && !readOnly ? (
            <Button size="sm" variant="ghost" className={impact && impact.editCount > 0 ? "h-6 text-[10.5px] text-muted-foreground" : "ml-auto h-6 text-[10.5px] text-muted-foreground"} onClick={start}>
              编辑产物
            </Button>
          ) : null}
        </div>
        <details open className="my-1">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            {envelope.kind} · {envelope.schemaVersion}
          </summary>
          <JsonTree key={focusPath ?? ""} value={envelope.payload} focusPath={focusPath} />
        </details>
        {history.length > 0 ? (
          <details className="my-1">
            <summary className="cursor-pointer text-muted-foreground hover:text-foreground">编辑历史（{history.length}）</summary>
            <div className="mt-1 flex flex-col gap-1">
              {history.map((entry, index) => (
                <div key={index} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="font-mono text-[10px] text-muted-foreground">{entry.at.replace("T", " ").slice(5, 19)}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {entry.before.slice(0, 10)} → {entry.after.slice(0, 10)}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto h-5 px-1 text-[10px] text-muted-foreground"
                      onClick={() => void toggleHistoryDiff(index, entry)}
                      title="看这次编辑改了哪些字段"
                    >
                      {historyDiff?.index === index ? "收起差异" : "差异"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-5 px-1 text-[10px] text-muted-foreground"
                      disabled={reverting}
                      onClick={() => void revertTo(index)}
                      title="把该阶段恢复到这条编辑之前的产物"
                    >
                      回滚到此条之前
                    </Button>
                  </div>
                  {historyDiff?.index === index ? (
                    <div className="my-1 rounded-md border border-border bg-muted/20 p-1.5">
                      {historyDiff.error ? (
                        <ErrorBox>{`读取差异失败：${historyDiff.error}`}</ErrorBox>
                      ) : historyDiff.result ? (
                        <ChangeTable changes={historyDiff.result.changes} />
                      ) : (
                        <Muted>读取差异…</Muted>
                      )}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </details>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      <SectionTitle>编辑产物 · {envelope.kind}</SectionTitle>
      {impact ? <ImpactLine impact={impact} /> : null}
      {patchable.length > 0 && check.value !== undefined && !check.jsonError ? (
        <FieldEditor fields={patchable} value={check.value} onChange={applyField} />
      ) : null}
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        spellCheck={false}
        rows={18}
        className="my-1 w-full resize-y rounded-md border border-input bg-muted/30 p-2 font-mono text-[11.5px] leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />
      {draftDiff && draftDiff.length > 0 ? (
        <div className="my-1 rounded-md border border-sky-400/40 bg-sky-400/10 p-2 text-[11px]">
          <div className="mb-0.5 font-medium text-sky-700">改动预览（{draftDiff.length} 处）</div>
          {draftDiff.slice(0, 8).map((change, index) => (
            <div key={index} className="flex gap-2 font-mono text-[10.5px] leading-4">
              <span className="shrink-0 text-muted-foreground">{change.path}</span>
              <span className="truncate text-red-600">-{change.before ?? "∅"}</span>
              <span className="truncate text-emerald-700">+{change.after ?? "∅"}</span>
            </div>
          ))}
          {draftDiff.length > 8 ? <div className="text-muted-foreground">…还有 {draftDiff.length - 8} 处</div> : null}
        </div>
      ) : null}
      {check.jsonError && <ErrorBox>{`JSON 解析失败：${check.jsonError}`}</ErrorBox>}
      {check.issues.length > 0 && (
        <div className="my-1 rounded-md border border-amber-400/40 bg-amber-400/10 p-2 text-[11px] text-amber-700">
          <div className="mb-0.5 font-medium">schema 不匹配（保存后会先跑一遍下游验证）：</div>
          {check.issues.map((issue, index) => (
            <div key={index} className="font-mono">
              {issue}
            </div>
          ))}
        </div>
      )}
      {outcome && !outcome.ok && (
        <ErrorBox>
          {`下游验证未通过${outcome.failedStageId ? `（${outcome.failedStageId}）` : ""}：${outcome.error}`}
        </ErrorBox>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={check.issues.length > 0 ? "destructive" : "default"}
          disabled={saving || Boolean(check.jsonError)}
          onClick={() => void save(false)}
        >
          {saving ? "验证并保存中…" : "保存（先验证下游）"}
        </Button>
        {outcome && !outcome.ok ? (
          <Button size="sm" variant="outline" disabled={saving} onClick={() => void save(true)} title="跳过下游验证，直接落盘（用于复现失败产物）">
            仍要保存
          </Button>
        ) : null}
        <Button size="sm" variant="outline" disabled={saving} onClick={() => setEditing(false)}>
          取消
        </Button>
        <Muted>只支持模型阶段产物；保存前会在内存里跑一遍确定性下游。</Muted>
      </div>
    </div>
  );
}

function FieldEditor({ fields, value, onChange }: { fields: readonly FieldSpec[]; value: unknown; onChange(value: unknown): void }) {
  return (
    <div className="my-1 rounded-md border border-border bg-muted/20 p-2">
      <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">字段</div>
      <div className="grid gap-2">
        {fields.map((field) => {
          const matches = expandPattern(value, field.path);
          if (matches.length === 0) return null;
          const isPattern = matches.length > 1 || matches[0]!.displayPath !== field.path;
          if (!isPattern) {
            return (
              <label key={field.path} className="flex items-center gap-2 text-[11px]">
                <span className="w-24 shrink-0 text-muted-foreground" title={field.path}>
                  {field.label}
                </span>
                {fieldControl(field, matches[0]!.value, (next) => onChange(setPatternAt(value, field.path, 0, next)))}
              </label>
            );
          }
          return (
            <div key={field.path} className="grid gap-1">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground" title={field.path}>
                {field.label}
              </span>
              {matches.map((match, index) => (
                <label key={match.displayPath} className="flex items-center gap-2 pl-2 text-[11px]">
                  <span className="w-24 shrink-0 truncate font-mono text-[10px] text-muted-foreground" title={match.displayPath}>
                    {match.displayPath}
                  </span>
                  {fieldControl(field, match.value, (next) => onChange(setPatternAt(value, field.path, index, next)))}
                </label>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function fieldControl(field: FieldSpec, current: unknown, onValue: (value: unknown) => void) {
  if (field.kind === "enum") {
    return (
      <select
        value={typeof current === "string" ? current : ""}
        onChange={(event) => onValue(event.target.value)}
        className="h-7 flex-1 rounded-md border border-input bg-card px-1.5 text-[11px]"
      >
        {(field.options ?? []).map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }
  if (field.kind === "number") {
    return (
      <input
        type="number"
        value={typeof current === "number" ? current : ""}
        onChange={(event) => onValue(event.target.value === "" ? undefined : Number(event.target.value))}
        className="h-7 flex-1 rounded-md border border-input bg-card px-1.5 text-[11px]"
      />
    );
  }
  return (
    <input
      value={typeof current === "string" ? current : ""}
      onChange={(event) => onValue(event.target.value)}
      className="h-7 flex-1 rounded-md border border-input bg-card px-1.5 text-[11px]"
    />
  );
}

function ImpactLine({ impact }: { impact: StageImpact }) {
  if (!impact.editable) {
    return <Muted>该阶段是确定性阶段：现算时会按当前代码重算，编辑产物不生效。</Muted>;
  }
  return (
    <div className="my-1 space-y-0.5 text-[11px] text-muted-foreground">
      {impact.recompute.length > 0 && <div>保存后重算：{impact.recompute.join(" / ")}</div>}
      {impact.reuse.length > 0 && <div>沿用旧产物（不会重调模型）：{impact.reuse.join(" / ")}</div>}
    </div>
  );
}
