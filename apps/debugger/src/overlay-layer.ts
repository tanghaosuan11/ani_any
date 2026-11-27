import type { PlaybackEngine } from "@aniany/runtime";
import { buildOverlay, pickBox, type OverlayData, type OverlayOptions } from "@aniany/debug-core";

const NS = "http://www.w3.org/2000/svg";

/** 播放器上的调试叠加层：布局框 / 相机 / 命中区域 / 选中与悬停。 */
export class OverlayLayer {
  private readonly svg: SVGSVGElement;
  private options: OverlayOptions = { layout: false, camera: false, hit: false };
  private selected: string | undefined;
  private hovered: string | undefined;
  private data: OverlayData | undefined;

  constructor(
    private readonly stage: HTMLElement,
    private readonly engine: PlaybackEngine
  ) {
    this.svg = document.createElementNS(NS, "svg");
    this.svg.setAttribute("class", "overlay-layer");
    this.svg.setAttribute("preserveAspectRatio", "none");
    stage.appendChild(this.svg);
  }

  setOptions(options: OverlayOptions): void {
    this.options = options;
    this.update();
  }

  /** 选中/悬停不进 `OverlayOptions`：它们和"显示哪些层"无关，始终可见。 */
  setSelection(selected: string | undefined, hovered?: string): void {
    if (this.selected === selected && this.hovered === hovered) return;
    this.selected = selected;
    this.hovered = hovered;
    this.update();
  }

  /** 画布点击：把客户端坐标换成舞台坐标，再按框命中最上层节点。 */
  pick(clientX: number, clientY: number): string | undefined {
    if (!this.data) return undefined;
    const rect = this.stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return undefined;
    const scale = rect.width / this.data.viewport.width;
    const point = { x: (clientX - rect.left) / scale, y: (clientY - rect.top) / scale };
    return pickBox(this.data.boxes, point)?.id || undefined;
  }

  update(): void {
    const viewport = this.engine.viewport ?? { width: 1920, height: 1080 };
    this.svg.setAttribute("viewBox", `0 0 ${viewport.width} ${viewport.height}`);
    this.svg.replaceChildren();
    const data = buildOverlay(this.engine);
    this.data = data;

    if (this.options.camera || this.options.layout) {
      const border = rect(data.safeArea.x, data.safeArea.y, data.safeArea.width, data.safeArea.height, "overlay-safe", "安全区");
      this.svg.appendChild(border);
    }
    if (this.options.camera) {
      if (data.camera) {
        const label = text(12, 22, `camera cx=${Math.round(data.camera.cx)} cy=${Math.round(data.camera.cy)} zoom=${data.camera.zoom.toFixed(2)}`);
        this.svg.appendChild(label);
        const cx = viewport.width / 2;
        const cy = viewport.height / 2;
        this.svg.appendChild(line(cx - 16, cy, cx + 16, cy, "overlay-cross"));
        this.svg.appendChild(line(cx, cy - 16, cx, cy + 16, "overlay-cross"));
      }
    }

    if (this.options.layout) {
      for (const box of data.boxes) {
        if (box.width < 1 || box.height < 1) continue;
        const el = rect(box.x, box.y, box.width, box.height, `overlay-box kind-${kindClass(box.kind)}`, box.id || box.kind);
        el.setAttribute("opacity", String(Math.min(1, Math.max(0.25, box.opacity))));
        this.svg.appendChild(el);
      }
    }

    if (this.options.hit) {
      for (const hit of data.hits) {
        const el = rect(
          hit.x,
          hit.y,
          hit.width,
          hit.height,
          `overlay-hit ${hit.role}`,
          `${hit.interactionId} · ${hit.role} · ${hit.space}`
        );
        this.svg.appendChild(el);
      }
    }

    const findBox = (id: string | undefined): (typeof data.boxes)[number] | undefined =>
      id ? (data.boxes.find((candidate) => candidate.id === id) ?? data.groupBoxes.find((candidate) => candidate.id === id)) : undefined;
    if (this.hovered && this.hovered !== this.selected) {
      const box = findBox(this.hovered);
      if (box) this.svg.appendChild(rect(box.x, box.y, box.width, box.height, "overlay-hover", box.id));
    }
    if (this.selected) {
      const box = findBox(this.selected);
      if (box) this.svg.appendChild(rect(box.x, box.y, box.width, box.height, "overlay-select", box.id));
    }
  }

  destroy(): void {
    this.svg.remove();
  }
}

function kindClass(kind: string): string {
  return /^[a-z0-9_-]+$/i.test(kind) ? kind.toLowerCase() : "unknown";
}

function rect(x: number, y: number, width: number, height: number, className: string, title: string): SVGRectElement {
  const el = document.createElementNS(NS, "rect");
  el.setAttribute("x", String(x));
  el.setAttribute("y", String(y));
  el.setAttribute("width", String(Math.max(0, width)));
  el.setAttribute("height", String(Math.max(0, height)));
  el.setAttribute("class", className);
  const titleEl = document.createElementNS(NS, "title");
  titleEl.textContent = title;
  el.appendChild(titleEl);
  return el;
}

function line(x1: number, y1: number, x2: number, y2: number, className: string): SVGLineElement {
  const el = document.createElementNS(NS, "line");
  el.setAttribute("x1", String(x1));
  el.setAttribute("y1", String(y1));
  el.setAttribute("x2", String(x2));
  el.setAttribute("y2", String(y2));
  el.setAttribute("class", className);
  return el;
}

function text(x: number, y: number, value: string): SVGTextElement {
  const el = document.createElementNS(NS, "text");
  el.setAttribute("x", String(x));
  el.setAttribute("y", String(y));
  el.setAttribute("class", "overlay-label");
  el.textContent = value;
  return el;
}
