import { useEffect, useState } from "react";
import type { ArtifactDiffResult, RunEditEntry } from "@aniany/debug-contracts";
import type { SourceKind } from "../data/client";
import { data } from "../data/client";
import { errorOf } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ChangeTable } from "./change-table";
import { ErrorBox, Muted, SectionTitle } from "./common";

/** 整个 run 的编辑审计：每次编辑改了哪个阶段、影响哪些下游、before/after 差异。 */
export function EditsPanel({
  runId,
  source,
  onOpenStage,
}: {
  runId: string;
  source?: SourceKind;
  onOpenStage(stageId: string): void;
}) {
  const [entries, setEntries] = useState<RunEditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diff, setDiff] = useState<{ index: number; result?: ArtifactDiffResult; error?: string } | null>(null);

  const readonly = source === "fixture";

  useEffect(() => {
    if (readonly) {
      setEntries([]);
      return;
    }
    let cancelled = false;
    setEntries(null);
    setError(null);
    data
      .runEdits(runId, source)
      .then((list) => {
        if (!cancelled) setEntries(list);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(`读取编辑记录失败：${errorOf(cause)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [runId, source, readonly]);

  const toggleDiff = async (index: number, entry: RunEditEntry): Promise<void> => {
    if (diff?.index === index) {
      setDiff(null);
      return;
    }
    setDiff({ index });
    try {
      const result = await data.artifactDiff({
        aRunId: runId,
        aRef: { contentHash: entry.before },
        bRunId: runId,
        bRef: { contentHash: entry.after },
      });
      setDiff({ index, result });
    } catch (cause) {
      setDiff({ index, error: errorOf(cause) });
    }
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">编辑审计</h2>
        <span className="font-mono text-[11px] text-muted-foreground">{runId.slice(-8)}</span>
        {entries ? <span className="text-[11px] text-muted-foreground">共 {entries.length} 次</span> : null}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {readonly ? <Muted>fixture 来源是只读的，没有编辑记录。</Muted> : null}
      {!readonly && entries === null && !error ? <Muted>读取编辑记录…</Muted> : null}
      {entries && entries.length === 0 && !readonly ? <Muted>这个 run 还没有编辑过产物。</Muted> : null}
      {entries && entries.length > 0 ? (
        <>
          <SectionTitle>按时间（旧 → 新）</SectionTitle>
          <div className="flex flex-col gap-1">
            {entries.map((entry, index) => (
              <div key={`${entry.at}:${index}`} className="flex flex-col gap-1 rounded-md border border-border bg-muted/20 px-2 py-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-mono text-[10px] text-muted-foreground">{entry.at.replace("T", " ").slice(5, 19)}</span>
                  <button className="font-mono text-[11px] hover:underline" onClick={() => onOpenStage(entry.stageId)} title="打开被编辑的阶段">
                    {entry.stageId}
                  </button>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {entry.before.slice(0, 10)} → {entry.after.slice(0, 10)}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto h-5 px-1 text-[10px] text-muted-foreground"
                    onClick={() => void toggleDiff(index, entry)}
                  >
                    {diff?.index === index ? "收起差异" : "差异"}
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-1 text-[10.5px] text-muted-foreground">
                  {entry.changedStages.length > 0 ? (
                    <>
                      <span>影响 {entry.changedStages.length} 个阶段</span>
                      {entry.changedStages.map((stageId) => (
                        <button
                          key={stageId}
                          className="rounded border border-border px-1 hover:text-foreground hover:underline"
                          onClick={() => onOpenStage(stageId)}
                        >
                          {stageId}
                        </button>
                      ))}
                    </>
                  ) : (
                    <span>这条记录没有前后快照（更早的编辑）</span>
                  )}
                </div>
                {diff?.index === index ? (
                  <div className="my-1 rounded-md border border-border bg-card p-1.5">
                    {diff.error ? (
                      <ErrorBox>{`读取差异失败：${diff.error}`}</ErrorBox>
                    ) : diff.result ? (
                      <ChangeTable changes={diff.result.changes} />
                    ) : (
                      <Muted>读取差异…</Muted>
                    )}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          <Muted className="mt-2">影响阶段来自编辑前后的 hash 快照；旧记录没有快照时只显示 hash 前后。</Muted>
        </>
      ) : null}
    </div>
  );
}
