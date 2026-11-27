/**
 * 浏览器端 demo 入口（被 esbuild 打包成 IIFE）。
 * 每个 stage 一个独立 PlaybackEngine，循环播放。
 */
import { WebRenderer } from "@aniany/renderer-web";
import { PlaybackEngine } from "@aniany/runtime";

declare global {
  var mountAniAny: (containerId: string, playableJson: string) => void;
}

globalThis.mountAniAny = (containerId: string, playableJson: string) => {
  const engine = new PlaybackEngine(playableJson);
  const container = document.getElementById(containerId);
  if (!container) return;

  const renderer = new WebRenderer(container);
  renderer.mount(engine);

  const start = performance.now();
  const loop = (): void => {
    const duration = Math.max(1, engine.duration);
    const t = (performance.now() - start) % duration;
    engine.seek(t);
    renderer.render(engine);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
};
