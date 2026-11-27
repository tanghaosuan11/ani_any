import { PlayerView } from "@/components/player-view";
import { isRecord } from "@/lib/utils";
import type { StageDetail } from "@/types";
import type { Visualizer, VisualizerProps } from "./registry";

function playableOf(stage: StageDetail): string | undefined {
  const payload = stage.envelope?.payload;
  const value = isRecord(payload) ? payload.playable : undefined;
  return typeof value === "string" ? value : undefined;
}

function CompileVisualizer(props: VisualizerProps) {
  const playable = playableOf(props.stage);
  if (!playable) return null;
  return (
    <PlayerView
      playable={playable}
      selection={props.selection}
      initialTime={props.initial?.time}
      onBundle={props.onBundle}
      onSelect={props.onSelect}
      onTime={props.onTime}
      runId={props.current.runId}
      {...(props.onError ? { onError: props.onError } : {})}
    />
  );
}

export const compileVisualizer: Visualizer = {
  id: "compile",
  available: (stage) => playableOf(stage) !== undefined,
  Component: CompileVisualizer,
};
