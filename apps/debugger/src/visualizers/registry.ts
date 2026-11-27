import type { ComponentType } from "react";
import type { RunDetail, StageDetail } from "@/types";
import type { PlayerBundle } from "@/components/player-view";
import type { StageInitial } from "@/components/stage-view";

export interface VisualizerProps {
  current: RunDetail;
  stage: StageDetail;
  initial?: StageInitial;
  selection: string | undefined;
  onBundle(bundle: PlayerBundle | null): void;
  onSelect(id: string | undefined): void;
  onTime(ms: number): void;
  onError?(message: string): void;
}

export interface Visualizer {
  id: string;
  available(stage: StageDetail): boolean;
  Component: ComponentType<VisualizerProps>;
}

const registry = new Map<string, Visualizer>();

export function registerVisualizer(visualizer: Visualizer): void {
  registry.set(visualizer.id, visualizer);
}

export function visualizerById(id: string | undefined): Visualizer | undefined {
  return id ? registry.get(id) : undefined;
}

export function visualizerIds(): readonly string[] {
  return [...registry.keys()];
}
