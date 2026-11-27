import { CompiledArtifactSchema, type CompiledArtifact } from "@aniany/contracts";
import { PlaybackEngine } from "@aniany/runtime";
import type { ArtifactKindAdapter, SummaryRow, TraceContribution } from "@aniany/debug-contracts";
import { asString, at, lengthOf, row } from "./helpers";

export const compiledArtifactAdapter: ArtifactKindAdapter<CompiledArtifact> = {
  kind: "compiled-artifact",
  schema: CompiledArtifactSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    const playable = asString(at(payload, "playable"));
    row(rows, "编译通过", at(payload, "ok") === true ? "是" : "否");
    row(rows, "issues", lengthOf(at(payload, "issues")));
    row(rows, "playable 字符数", playable?.length);
    return rows;
  },
  blocks: () => [],
  visualizer: "compile",
  trace(payload, ctx) {
    if (!ctx.nodeId) return undefined;
    try {
      const engine = new PlaybackEngine(payload.playable);
      const node = engine.nodes.find((candidate) => candidate.kind !== "transform" && candidate.id === ctx.nodeId);
      if (!node) return undefined;
      const contribution: TraceContribution = {
        text: `节点 ${ctx.nodeId} · ${node.kind}${node.kind === "leaf" ? ` · ${node.shape.kind}` : ""}`,
      };
      return [contribution];
    } catch {
      return undefined;
    }
  },
};
