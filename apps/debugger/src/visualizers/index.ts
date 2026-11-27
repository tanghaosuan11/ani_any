import { compileVisualizer } from "./compile";
import { registerVisualizer } from "./registry";

registerVisualizer(compileVisualizer);

export { visualizerById, visualizerIds, type Visualizer, type VisualizerProps } from "./registry";
