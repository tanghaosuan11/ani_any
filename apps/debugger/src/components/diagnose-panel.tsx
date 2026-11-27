import { useEffect, useState } from "react";
import type { RunDiagnosis } from "@aniany/debug-core";
import type { RunDetail } from "../types";
import type { SourceKind } from "../data/client";
import { data } from "../data/client";
import { cn, errorOf } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorBox, Muted, SectionTitle } from "./common";

function severityClass(severity: RunDiagnosis["findings"][number]["severity"]): string {
  if (severity === "error") return "border-red-500/40 bg-red-500/5 text-red-700";
  if (severity === "warn") return "border-amber-500/40 bg-amber-500/5 text-amber-700";
  return "border-border bg-muted/20 text-muted-foreground";
}

/** 运行级诊断：把失败/跳过/重试/compile 诊断/编辑/最慢阶段收成一份结论。 */
export function DiagnosePanel({
  current,
  source,
  onOpenStage,
}: {
  current: RunDetail;
  source?: SourceKind;
  onOpenStage(stageId: string): void;
}) {
  const [diagnosis, setDiagnosis] = useState<RunDiagnosis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setCopied(false);
    try {
      setDiagnosis(await data.runDiagnosis(current.runId, source));
    } catch (cause) {
      setError(`诊断失败：${errorOf(cause)}`);
      setDiagnosis(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [current.runId, source]);

  const copy = async (): Promise<void> => {
    if (!diagnosis) return;
    const lines = [
      `# ${current.runId}`,
      diagnosis.summary,
      ...diagnosis.findings.map(
        (finding) =>
          `- [${finding.severity}] ${finding.title}${finding.stageId ? `（${finding.stageId}）` : ""}${finding.detail ? `：${finding.detail}` : ""}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
    } catch (cause) {
      setError(`复制失败：${errorOf(cause)}`);
    }
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">诊断</h2>
        <span className="font-mono text-[11px] text-muted-foreground">{current.runId.slice(-8)}</span>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? "诊断中…" : "重新诊断"}
        </Button>
        {diagnosis ? (
          <Button size="sm" variant="ghost" onClick={() => void copy()}>
            {copied ? "已复制" : "复制结论"}
          </Button>
        ) : null}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {loading && !diagnosis ? <Muted>按当前代码现算并收集异常…</Muted> : null}
      {diagnosis ? (
        <>
          <div className="my-1 text-[12px] font-medium">
            {diagnosis.summary}
            <span className="ml-2 text-[10.5px] font-normal text-muted-foreground">status: {diagnosis.status}</span>
          </div>
          {diagnosis.findings.length > 0 ? (
            <>
              <SectionTitle>发现（{diagnosis.findings.length}）</SectionTitle>
              <div className="flex flex-col gap-1">
                {diagnosis.findings.map((finding, index) => {
                  const stageId = finding.stageId;
                  return (
                    <div
                      key={`${finding.code}:${index}`}
                      className={cn("rounded-md border px-2 py-1", severityClass(finding.severity))}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] uppercase tracking-wider opacity-70">{finding.severity}</span>
                        <span className="text-[11.5px] font-medium">{finding.title}</span>
                        {stageId ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="ml-auto h-5 px-1 text-[10px]"
                            onClick={() => onOpenStage(stageId)}
                          >
                            打开阶段
                          </Button>
                        ) : null}
                      </div>
                      {finding.detail ? (
                        <div className="mt-0.5 font-mono text-[10.5px] whitespace-pre-wrap opacity-80">{finding.detail}</div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <Muted className="mt-2">没有发现异常：阶段全部成功，compile 无诊断，也没有编辑。</Muted>
          )}
        </>
      ) : null}
    </div>
  );
}
