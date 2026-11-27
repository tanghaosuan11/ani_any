import type { ComponentRecipe, DiagramSpec, SceneAnimation } from "@aniany/contracts";
import {
  bicycleDiagram,
  bicycleRecipe,
  circuitDiagramRecipe,
  mechanicsDiagram,
  mechanicsRecipe,
} from "@aniany/components";
import { bakeMotionTracks, bakeScaleTrack, simulateRolling } from "@aniany/figures";

/**
 * 电路 / 力学 / 单车三个演示案例的共享定义。
 *
 * 供两处使用：
 * - `scripts/demo.ts`（独立 HTML demo）
 * - `scripts/build-demo-playable.ts`（玩家 5173 的 playable）
 *
 * 动画的 keyframe 时长依赖编译出来的 scene duration，所以 `animations(duration)` 是函数。
 */

export interface DiagramExample {
  id: string;
  question: string;
  narration: string;
  recipe: ComponentRecipe;
  spec: DiagramSpec;
  animations: (duration: number) => SceneAnimation[];
}

const circuitRecipe = circuitDiagramRecipe();
const circuitSpec: DiagramSpec = {
  canvas: { width: 400, height: 220 },
  symbols: [
    { id: "b1", ref: "battery", at: { x: 80, y: 160 } },
    { id: "r1", ref: "resistor", at: { x: 320, y: 160 } },
    { id: "l1", ref: "lamp", at: { x: 200, y: 60 } },
  ],
  connectors: [
    {
      id: "w1",
      from: { ref: "b1", pin: "b" },
      to: { ref: "r1", pin: "a" },
      route: "straight",
      style: { stroke: "accent.primary", width: 2, dash: [6, 4] },
    },
    {
      id: "w2",
      from: { ref: "r1", pin: "b" },
      to: { ref: "l1", pin: "b" },
      route: "orthogonal",
      style: { stroke: "accent.primary", width: 2, dash: [6, 4] },
    },
    {
      id: "w3",
      from: { ref: "l1", pin: "a" },
      to: { ref: "b1", pin: "a" },
      route: "orthogonal",
      style: { stroke: "accent.primary", width: 2, dash: [6, 4] },
    },
  ],
  labels: [
    { id: "lb-b", at: { x: 62, y: 190 }, text: "电池" },
    { id: "lb-r", at: { x: 302, y: 190 }, text: "电阻" },
    { id: "lb-l", at: { x: 182, y: 14 }, text: "灯泡" },
  ],
};

function circuitAnimations(duration: number): SceneAnimation[] {
  const keyframes: Array<{ at: number; value: number; easing: "linear" }> = [];
  const step = 300;
  for (let at = 0; at <= duration + step; at += step) {
    keyframes.push({ at: Math.min(duration, at), value: (at / step) * 20, easing: "linear" });
    if (at >= duration) break;
  }
  return ["w1", "w2", "w3"].map((id) => ({ target: { kind: "node" as const, id: `n-b1#${id}` }, property: "dashOffset" as const, keyframes }));
}

const mechanicsRec = mechanicsRecipe();
const mechanicsSpec = mechanicsDiagram({
  width: 400,
  height: 240,
  wheel: { id: "wheel", at: { x: 100, y: 174 } },
  forces: [
    { id: "f1", at: { x: 100, y: 174 }, angle: -90, magnitude: 1 },
    { id: "f2", at: { x: 100, y: 174 }, angle: 0, magnitude: 1 },
  ],
});

function mechanicsAnimations(duration: number): SceneAnimation[] {
  const samples = simulateRolling({ radius: 18, velocity: 45, duration, dt: 100 });
  return [
    ...bakeMotionTracks({ nodeId: "n-b1#wheel", samples, pivot: { x: 0, y: 0 } }),
    ...bakeMotionTracks({ nodeId: "n-b1#f1", samples, translate: true, rotate: false }),
    ...bakeMotionTracks({ nodeId: "n-b1#f2", samples, translate: true, rotate: false }),
    bakeScaleTrack("n-b1#f1", 1, 1.6, 0, duration * 0.6),
    bakeScaleTrack("n-b1#f2", 0.6, 1.2, duration * 0.3, duration * 0.6),
  ];
}

const bicycleRec = bicycleRecipe();
const bicycleSpec = bicycleDiagram({ width: 400, height: 240, wheelbase: 200 });

function bicycleAnimations(duration: number): SceneAnimation[] {
  const spin = (id: string, turns: number): SceneAnimation => ({
    target: { kind: "node", id: `n-b1#${id}` },
    property: "rotate",
    pivot: { x: 0, y: 0 },
    keyframes: [
      { at: 0, value: 0, easing: "linear" },
      { at: duration, value: 360 * turns, easing: "linear" },
    ],
  });
  return [spin("rear", 2), spin("front", 2), spin("crank", 4)];
}

export const diagramExamples: DiagramExample[] = [
  {
    id: "circuit",
    question: "电路中的电流是怎么流动的？",
    narration: "电流从电池正极出发，经过电阻和灯泡，再回到负极。",
    recipe: circuitRecipe,
    spec: circuitSpec,
    animations: circuitAnimations,
  },
  {
    id: "mechanics",
    question: "滚轮在水平面上滚动时受力如何变化？",
    narration: "滚轮在水平面上滚动，同时受到向上的支持力和水平方向的力。",
    recipe: mechanicsRec,
    spec: mechanicsSpec,
    animations: mechanicsAnimations,
  },
  {
    id: "bicycle",
    question: "自行车前进时车轮和曲柄如何转动？",
    narration: "自行车前进时，前后轮和曲柄一起转动。",
    recipe: bicycleRec,
    spec: bicycleSpec,
    animations: bicycleAnimations,
  },
];
