/** 画布缩放：保持锚点（相对 wrap）下方的内容不动。 */
export interface ZoomState {
  zoom: number;
  pan: { x: number; y: number };
}

export interface ZoomInput extends ZoomState {
  baseOffset: { x: number; y: number };
  factor: number;
  anchor?: { x: number; y: number };
  min?: number;
  max?: number;
}

export function zoomView(input: ZoomInput): ZoomState {
  const min = input.min ?? 0.5;
  const max = input.max ?? 4;
  const next = Math.min(max, Math.max(min, input.zoom * input.factor));
  if (next === input.zoom) return { zoom: input.zoom, pan: input.pan };
  if (!input.anchor) return { zoom: next, pan: input.pan };

  const offset = { x: input.baseOffset.x + input.pan.x, y: input.baseOffset.y + input.pan.y };
  const ratio = next / input.zoom;
  const anchor = input.anchor;
  return {
    zoom: next,
    pan: {
      x: anchor.x - ratio * (anchor.x - offset.x) - input.baseOffset.x,
      y: anchor.y - ratio * (anchor.y - offset.y) - input.baseOffset.y,
    },
  };
}
