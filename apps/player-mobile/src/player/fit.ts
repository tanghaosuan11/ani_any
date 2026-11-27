export interface Size {
  width: number;
  height: number;
}

export interface Fit {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/** 舞台等比放进容器并居中；容器还没布局好时返回 undefined。 */
export function fitViewport(container: Size, viewport: Size): Fit | undefined {
  if (container.width <= 0 || container.height <= 0 || viewport.width <= 0 || viewport.height <= 0) return undefined;
  const scale = Math.min(container.width / viewport.width, container.height / viewport.height);
  return {
    scale,
    offsetX: (container.width - viewport.width * scale) / 2,
    offsetY: (container.height - viewport.height * scale) / 2,
  };
}
