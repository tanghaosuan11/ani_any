import type { ArtifactDiffResult, ArtifactPin } from "@aniany/debug-contracts";
import { Button } from "@/components/ui/button";
import { SectionTitle } from "./common";
import { ChangeTable } from "./change-table";

export function ArtifactDiffPanel({
  pin,
  result,
  onClose,
}: {
  pin: ArtifactPin;
  result: ArtifactDiffResult;
  onClose(): void;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-semibold">产物对比 · {pin.stageId}</h2>
        <span className="font-mono text-[11px] text-muted-foreground">
          {result.a.slice(0, 8)} → {result.b.slice(0, 8)}
        </span>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClose}>
          关闭
        </Button>
      </div>
      {result.changes.length > 0 ? <SectionTitle>变化（{result.changes.length}）</SectionTitle> : null}
      <ChangeTable changes={result.changes} />
    </div>
  );
}
