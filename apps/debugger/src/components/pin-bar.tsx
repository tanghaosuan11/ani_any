import type { ArtifactPin } from "@aniany/debug-contracts";

/** 钉住的产物：点一项与当前阶段对比，× 取消钉住。 */
export function PinBar({
  pins,
  onCompare,
  onRemove,
}: {
  pins: readonly ArtifactPin[];
  onCompare(pin: ArtifactPin): void;
  onRemove(pin: ArtifactPin): void;
}) {
  if (pins.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-border px-2.5 py-1 text-[11px]">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">钉住</span>
      {pins.map((pin) => (
        <span
          key={`${pin.runId}:${pin.ref.contentHash}`}
          className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5"
        >
          <button
            className="font-mono hover:underline"
            title={`${pin.stageId} · ${pin.ref.contentHash}`}
            onClick={() => onCompare(pin)}
          >
            {pin.stageId} #{pin.ref.contentHash.slice(0, 6)}
          </button>
          <button className="text-muted-foreground/60 hover:text-foreground" title="取消钉住" onClick={() => onRemove(pin)}>
            ×
          </button>
        </span>
      ))}
      <span className="ml-auto text-muted-foreground/60">点钉住的产物与当前阶段对比</span>
    </div>
  );
}
