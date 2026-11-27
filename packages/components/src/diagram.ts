import {
  DiagramSpecSchema,
  type ComponentEditorSpec,
  type ComponentRecipe,
  type ConnectorSpec,
  type Diagnostic,
  type DiagramSpec,
  type KernelNode,
  type Paint,
  type SymbolLibrary,
  type Vec2,
} from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TEXT_TOKEN_SIZE, applyMatrix, measureText, placeMatrix, translate } from "@aniany/core";
import { arrowHead, routePathAvoiding, routeThrough, type RouteRect } from "./routing";

/**
 * diagram 组件：把「符号实例 + 连线 + 标注」展开成内核子树。
 *
 * - 整张图是一个场景节点，自带局部坐标系；layout 只摆放整个块。
 * - 符号 id / 连线 id / 标注 id 都通过 ctx.ref 变成 `sceneId:nodeId#partId`，
 *   可直接被 timeline 动画（rotate / dashOffset / opacity ...）引用。
 * - 连线在 expand 内按命名引脚路由，不依赖全局 layout。
 */

export interface DiagramRecipeOptions {
  /** 组件类型名，默认 "diagram"。 */
  type?: string;
  /** 实现的 Capability id（如 visual.diagram.circuit）。 */
  implements?: string[];
  library: SymbolLibrary;
  /** 额外的领域校验（如电路短路）；在通用结构校验之后执行。 */
  validate?: (spec: DiagramSpec, library: SymbolLibrary) => Diagnostic[];
  /** 领域自带的编辑器元数据；不给就不进组件编辑器目录。 */
  editor?: ComponentEditorSpec;
}

/** 示意图编辑器的通用字段；各领域只给自己的默认 spec 与标题。 */
export function diagramEditor(defaults: DiagramSpec, titleKey: string): ComponentEditorSpec {
  return {
    version: "1",
    titleKey,
    defaults,
    fields: [
      { path: "/canvas", labelKey: "editor.field.canvas", control: "object" },
      { path: "/symbols", labelKey: "editor.field.symbols", control: "list" },
      { path: "/connectors", labelKey: "editor.field.connectors", control: "list", advanced: true },
      { path: "/labels", labelKey: "editor.field.labels", control: "list", advanced: true },
      { path: "/parts", labelKey: "editor.field.parts", control: "list", advanced: true },
    ],
  };
}

/** 通用结构校验：符号/引脚/连线/标注的引用完整性。 */
export function validateDiagramStructure(spec: DiagramSpec, library: SymbolLibrary): Diagnostic[] {
  const issues: Diagnostic[] = [];
  const symbols = new Map<string, DiagramSpec["symbols"][number]>();

  for (const symbol of spec.symbols) {
    if (symbols.has(symbol.id)) {
      issues.push({ code: "DIAGRAM_DUPLICATE_ID", severity: "error", message: `符号 id 重复：${symbol.id}`, targetRef: symbol.id });
    }
    symbols.set(symbol.id, symbol);
    if (!library[symbol.ref]) {
      issues.push({ code: "DIAGRAM_UNKNOWN_SYMBOL", severity: "error", message: `未知符号：${symbol.ref}`, targetRef: symbol.id });
    }
  }

  const connectorIds = new Set<string>();
  for (const connector of spec.connectors ?? []) {
    if (connectorIds.has(connector.id)) {
      issues.push({ code: "DIAGRAM_DUPLICATE_ID", severity: "error", message: `连线 id 重复：${connector.id}`, targetRef: connector.id });
    }
    connectorIds.add(connector.id);

    for (const endpoint of [connector.from, connector.to]) {
      const symbol = symbols.get(endpoint.ref);
      if (!symbol) {
        issues.push({
          code: "DIAGRAM_UNKNOWN_SYMBOL",
          severity: "error",
          message: `连线 ${connector.id} 引用了不存在的符号 ${endpoint.ref}`,
          targetRef: connector.id,
        });
        continue;
      }
      const def = library[symbol.ref];
      if (def && !(endpoint.pin in def.pins)) {
        issues.push({
          code: "DIAGRAM_UNKNOWN_PIN",
          severity: "error",
          message: `连线 ${connector.id} 引用了 ${symbol.ref} 上不存在的引脚 ${endpoint.pin}`,
          targetRef: connector.id,
        });
      }
    }

    if (connector.from.ref === connector.to.ref && connector.from.pin === connector.to.pin) {
      issues.push({ code: "DIAGRAM_SELF_LOOP", severity: "error", message: `连线 ${connector.id} 两端是同一个引脚`, targetRef: connector.id });
    }
  }

  const labelIds = new Set<string>();
  for (const label of spec.labels ?? []) {
    if (labelIds.has(label.id)) {
      issues.push({ code: "DIAGRAM_DUPLICATE_ID", severity: "error", message: `标注 id 重复：${label.id}`, targetRef: label.id });
    }
    labelIds.add(label.id);
  }

  issues.push(...labelOverlaps(spec, library));
  return issues;
}

/** 标注压住符号时允许的容差（贴边不算重叠）。 */
const OVERLAP_TOLERANCE = 2;

/**
 * 标注文字压住符号图形时给出警告（不阻断编译）。
 * 标注按 text.label 字号测量、以 at 为左上角；符号按库里的 bounds 经摆放矩阵（平移 / 旋转 / 缩放）取外接框。
 */
function labelOverlaps(spec: DiagramSpec, library: SymbolLibrary): Diagnostic[] {
  const fontSize = TEXT_TOKEN_SIZE["text.label"]!;
  const symbolBoxes = spec.symbols.flatMap((symbol) => {
    const def = library[symbol.ref];
    if (!def) return [];
    const matrix = placeMatrix(symbol.at, symbol.rotate ?? 0, symbol.scale ?? 1, symbol.pivot ?? def.pivot ?? { x: 0, y: 0 });
    const { x, y, width, height } = def.bounds;
    const corners = [
      { x, y },
      { x: x + width, y },
      { x, y: y + height },
      { x: x + width, y: y + height },
    ].map((corner) => applyMatrix(matrix, corner));
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    return [{ id: symbol.id, left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }];
  });

  const issues: Diagnostic[] = [];
  for (const label of spec.labels ?? []) {
    const size = measureText(label.text, { fontSize, lineHeight: Math.round(fontSize * LINE_HEIGHT_RATIO) });
    const box = { left: label.at.x, right: label.at.x + size.width, top: label.at.y, bottom: label.at.y + size.height };
    for (const symbol of symbolBoxes) {
      if (label.inside === symbol.id) {
        if (box.left < symbol.left - OVERLAP_TOLERANCE || box.right > symbol.right + OVERLAP_TOLERANCE) {
          issues.push({
            code: "DIAGRAM_LABEL_OVERFLOW",
            severity: "warning",
            message: `标注 ${label.id}「${label.text}」比所在符号 ${symbol.id} 更宽`,
            targetRef: label.id,
          });
        }
        continue;
      }
      const overlapX = Math.min(box.right, symbol.right) - Math.max(box.left, symbol.left);
      const overlapY = Math.min(box.bottom, symbol.bottom) - Math.max(box.top, symbol.top);
      if (overlapX > OVERLAP_TOLERANCE && overlapY > OVERLAP_TOLERANCE) {
        issues.push({
          code: "DIAGRAM_LABEL_OVERLAP",
          severity: "warning",
          message: `标注 ${label.id}「${label.text}」压住了符号 ${symbol.id}`,
          targetRef: label.id,
        });
      }
    }
  }
  return issues;
}

/**
 * 引脚的向外法线（符号局部坐标）：按引脚相对包围盒中心的归一化位置判断所在边，
 * 左右边取水平、上下边取竖直；包围盒退化（如不可见的端点）时无法线。
 */
function pinNormal(bounds: { x: number; y: number; width: number; height: number }, pin: Vec2): Vec2 | undefined {
  if (bounds.width <= 0 || bounds.height <= 0) return undefined;
  const dx = (pin.x - (bounds.x + bounds.width / 2)) / (bounds.width / 2);
  const dy = (pin.y - (bounds.y + bounds.height / 2)) / (bounds.height / 2);
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return undefined;
  return Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) };
}

function parseSpec(props: unknown): DiagramSpec | undefined {
  try {
    return DiagramSpecSchema.parse(props);
  } catch {
    return undefined;
  }
}

/**
 * spec 的墨迹范围（符号外接框 ∪ 标注文本）；坐标已按当前摆放矩阵展开。
 * 画布本身不参与，便于把固定画布收紧到真实内容。
 */
export interface InkBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function diagramInkBounds(spec: DiagramSpec, library: SymbolLibrary): InkBounds | undefined {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const symbol of spec.symbols) {
    const def = library[symbol.ref];
    if (!def) continue;
    const matrix = placeMatrix(symbol.at, symbol.rotate ?? 0, symbol.scale ?? 1, symbol.pivot ?? def.pivot ?? { x: 0, y: 0 });
    const { x, y, width, height } = def.bounds;
    for (const corner of [
      { x, y },
      { x: x + width, y },
      { x, y: y + height },
      { x: x + width, y: y + height },
    ]) {
      const point = applyMatrix(matrix, corner);
      left = Math.min(left, point.x);
      top = Math.min(top, point.y);
      right = Math.max(right, point.x);
      bottom = Math.max(bottom, point.y);
    }
  }
  const fontSize = TEXT_TOKEN_SIZE["text.label"]!;
  const lineHeight = Math.round(fontSize * LINE_HEIGHT_RATIO);
  for (const label of spec.labels ?? []) {
    const size = measureText(label.text, { fontSize, lineHeight });
    left = Math.min(left, label.at.x);
    top = Math.min(top, label.at.y);
    right = Math.max(right, label.at.x + size.width);
    bottom = Math.max(bottom, label.at.y + size.height);
  }
  return Number.isFinite(left) ? { left, top, right, bottom } : undefined;
}

/**
 * spec 的实际可见范围：画布 ∪ 墨迹。
 * 标注写在画布外很常见（如力箭头尖端的 G），measure 只报画布会让布局把标注推出安全区。
 */
function specBounds(spec: DiagramSpec, library: SymbolLibrary): { width: number; height: number } {
  const ink = diagramInkBounds(spec, library);
  return {
    width: Math.ceil(Math.max(spec.canvas.width, ink?.right ?? 0)),
    height: Math.ceil(Math.max(spec.canvas.height, ink?.bottom ?? 0)),
  };
}

/**
 * 把固定画布收紧到真实内容（四周留 pad）。符号与标注一起平移，绘制坐标不变；
 * 用于画布按「元件 + 力」留了大量空白、fill 放大后主体仍偏小的领域图（如受力图）。
 */
export function tightenDiagramSpec(spec: DiagramSpec, library: SymbolLibrary, pad = 12): DiagramSpec {
  const ink = diagramInkBounds(spec, library);
  if (!ink) return spec;
  const dx = pad - ink.left;
  const dy = pad - ink.top;
  const shift = (at: { x: number; y: number }) => ({ x: Math.round(at.x + dx), y: Math.round(at.y + dy) });
  const width = Math.max(1, Math.ceil(ink.right - ink.left + pad * 2));
  const height = Math.max(1, Math.ceil(ink.bottom - ink.top + pad * 2));
  return {
    ...spec,
    canvas: { width, height },
    symbols: spec.symbols.map((symbol) => ({ ...symbol, at: shift(symbol.at) })),
    ...(spec.labels ? { labels: spec.labels.map((label) => ({ ...label, at: shift(label.at) })) } : {}),
  };
}

/**
 * 没有显式 parts 的示意图按结构自动分组：符号 → 连线 → 标注。
 * 连线依赖两端符号，时间轴据此按「先元件、再导线、最后标注」的顺序展开。
 */
function resolvedParts(spec: DiagramSpec): NonNullable<DiagramSpec["parts"]> {
  if (spec.parts && spec.parts.length > 0) return spec.parts;
  return [
    ...spec.symbols.map((symbol) => ({
      name: symbol.id,
      members: [symbol.id],
      enter: "pop" as const,
      origin: symbol.at,
    })),
    ...(spec.connectors ?? []).map((connector) => ({
      name: connector.id,
      members: [connector.id],
      dependsOn: [connector.from.ref, connector.to.ref],
      enter: "draw" as const,
    })),
    ...(spec.labels ?? []).map((label) => ({
      name: label.id,
      members: [label.id],
      enter: "fade" as const,
    })),
  ];
}

export function diagramRecipe(options: DiagramRecipeOptions): ComponentRecipe {
  const { library, type = "diagram", validate: domainValidate } = options;

  return {
    type,
    version: "1",
    propsSchema: DiagramSpecSchema,
    ...(options.editor ? { editor: options.editor } : {}),
    styleNamespaces: ["ui"],
    measurementCapability: "measure.diagram",
    rendererCapabilities: ["renderer.web", "path", "rect", "ellipse", "text", "group", "transform", "clip", "stroke.dash"],
    semanticCategory: "diagram",
    implements: options.implements ?? [],

    measure(props) {
      const spec = parseSpec(props);
      if (spec) return specBounds(spec, library);
      return { width: 320, height: 200 };
    },

    parts(props) {
      const spec = parseSpec(props);
      if (!spec) return [];
      return resolvedParts(spec).map((part) => ({
        name: part.name,
        ...(part.dependsOn ? { dependsOn: part.dependsOn } : {}),
        ...(part.enter ? { enter: part.enter } : {}),
        ...(part.origin ? { origin: part.origin } : {}),
      }));
    },

    validate(props) {
      const spec = parseSpec(props);
      if (!spec) return [{ code: "DIAGRAM_INVALID", severity: "error", message: "diagram props 不是合法的 DiagramSpec" }];
      const issues = validateDiagramStructure(spec, library);
      if (domainValidate) issues.push(...domainValidate(spec, library));
      return issues;
    },

    expand(props, ctx) {
      const spec = parseSpec(props);
      const children: KernelNode[] = [];
      // 引脚解析失败 → 空图（validate 会报错，renderer 不会崩）。
      if (!spec) return { kind: "group", id: ctx.ref("root"), children };

      const worldPins = new Map<string, Vec2>();
      /** 引脚的向外法线（世界坐标，单位向量）：curve 连线沿它进出。 */
      const pinNormals = new Map<string, Vec2>();
      const symbolLinear = new Map<string, (v: Vec2) => Vec2>();
      const obstacleRects: RouteRect[] = [];
      // 部件：同一部件的元素包进以部件名为 id 的组（组在第一个成员出现处插入）；不属于部件的元素照常平铺。
      const partOf = new Map((spec.parts ?? []).flatMap((part) => part.members.map((member) => [member, part.name] as const)));
      const partGroups = new Map<string, KernelNode[]>();
      const emit = (memberId: string, nodes: KernelNode[]) => {
        const part = partOf.get(memberId);
        if (!part) {
          children.push(...nodes);
          return;
        }
        let group = partGroups.get(part);
        if (!group) {
          group = [];
          partGroups.set(part, group);
          children.push({ kind: "group", id: ctx.ref(part), children: group });
        }
        group.push(...nodes);
      };

      for (const symbol of spec.symbols) {
        const def = library[symbol.ref];
        if (!def) continue;
        const pivot = symbol.pivot ?? def.pivot ?? { x: 0, y: 0 };
        const matrix = placeMatrix(symbol.at, symbol.rotate ?? 0, symbol.scale ?? 1, pivot);
        emit(symbol.id, [
          {
            kind: "transform",
            matrix,
            child: { kind: "group", id: ctx.ref(symbol.id), children: def.draw(symbol.params) },
          },
        ]);
        const origin = applyMatrix(matrix, { x: 0, y: 0 });
        const linear = (v: Vec2): Vec2 => {
          const w = applyMatrix(matrix, v);
          return { x: w.x - origin.x, y: w.y - origin.y };
        };
        symbolLinear.set(symbol.id, linear);
        for (const [pin, local] of Object.entries(def.pins)) {
          worldPins.set(`${symbol.id}#${pin}`, applyMatrix(matrix, local));
          const normal = pinNormal(def.bounds, local);
          if (normal) {
            const w = linear(normal);
            const n = Math.hypot(w.x, w.y) || 1;
            pinNormals.set(`${symbol.id}#${pin}`, { x: w.x / n, y: w.y / n });
          }
        }

        const b = def.bounds;
        const corners = [
          { x: b.x, y: b.y },
          { x: b.x + b.width, y: b.y },
          { x: b.x + b.width, y: b.y + b.height },
          { x: b.x, y: b.y + b.height },
        ].map((corner) => applyMatrix(matrix, corner));
        const xs = corners.map((corner) => corner.x);
        const ys = corners.map((corner) => corner.y);
        obstacleRects.push({
          x: Math.min(...xs),
          y: Math.min(...ys),
          width: Math.max(...xs) - Math.min(...xs),
          height: Math.max(...ys) - Math.min(...ys),
        });
      }

      let detourLane = 0;
      for (const connector of spec.connectors ?? []) {
        const endPoint = (end: ConnectorSpec["from"]): Vec2 | undefined => {
          const pin = worldPins.get(`${end.ref}#${end.pin}`);
          if (!pin || !end.shift) return pin;
          const shift = symbolLinear.get(end.ref)!(end.shift);
          return { x: pin.x + shift.x, y: pin.y + shift.y };
        };
        const from = endPoint(connector.from);
        const to = endPoint(connector.to);
        if (!from || !to) continue;

        const mode = connector.route ?? "straight";
        const routed =
          mode === "curve" || connector.via?.length
            ? routeThrough(from, connector.via ?? [], to, mode, {
                ...(mode === "curve" && pinNormals.has(`${connector.from.ref}#${connector.from.pin}`) ? { start: pinNormals.get(`${connector.from.ref}#${connector.from.pin}`)! } : {}),
                ...(mode === "curve" && pinNormals.has(`${connector.to.ref}#${connector.to.pin}`) ? { end: pinNormals.get(`${connector.to.ref}#${connector.to.pin}`)! } : {}),
              })
            : routePathAvoiding(from, to, mode, obstacleRects, detourLane);
        if (routed.detoured) detourLane += 1;
        const d = routed.d;
        const arrow = connector.arrow ?? "none";
        const token = connector.style?.stroke ?? "line.strong";
        const paint: Paint[] = [
          {
            kind: "stroke",
            token,
            ...(connector.style?.width !== undefined ? { width: connector.style.width } : {}),
            ...(connector.style?.dash ? { dash: connector.style.dash } : {}),
          },
        ];
        const line: KernelNode[] = [{ kind: "leaf", id: ctx.ref(connector.id), shape: { kind: "path", d }, paint }];

        // 箭头独立成 leaf：与折线共用 path 时，SVG 的 fill 会隐式闭合开放折线，正交线变成大三角形。
        // 箭头随连线进部件组，隐藏连线时一起隐藏。
        const arrowPaint: Paint[] = [{ kind: "fill", token }];
        if (arrow === "end" || arrow === "both") {
          line.push({ kind: "leaf", shape: { kind: "path", d: arrowHead(to, routed.end) }, paint: arrowPaint });
        }
        if (arrow === "both") {
          line.push({ kind: "leaf", shape: { kind: "path", d: arrowHead(from, routed.start) }, paint: arrowPaint });
        }
        emit(connector.id, line);
      }

      for (const label of spec.labels ?? []) {
        emit(label.id, [
          {
            kind: "transform",
            matrix: translate(label.at.x, label.at.y),
            child: {
              kind: "leaf",
              id: ctx.ref(label.id),
              shape: { kind: "text", runs: [{ text: label.text }], style: { token: "text.label" } },
              paint: [{ kind: "fill", token: "text.primary" }],
            },
          },
        ]);
      }

      return { kind: "group", id: ctx.ref("root"), children };
    },
  };
}
