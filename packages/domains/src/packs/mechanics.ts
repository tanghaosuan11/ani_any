import type {
  DiagramSpec,
  Diagnostic,
  DirectionPolicy,
  DomainComposer,
  DomainPack,
  FigurePlan,
} from "@aniany/contracts";
import { mechanicsDiagram, mechanicsSymbols, tightenDiagramSpec, validateMechanics } from "@aniany/components";

/**
 * 力学 DomainPack：受力示意图。
 *
 * 边界：只依赖 contracts / components。
 * - 模型（figure-plan）只给「谁受哪些力、力的种类与相对大小」；
 * - 重力方向、支持力（垂直接触面）方向由本领域确定性给；摩擦力/外力用模型给的角度；
 * - 画布上的位置由 mechanicsDiagram 的固定构图给出，模型不输出坐标。
 */

export const MECHANICS_CANVAS = { width: 560, height: 380 };
export const MECHANICS_SUPPORT_AT = { x: MECHANICS_CANVAS.width / 2, y: MECHANICS_CANVAS.height * 0.8 };

type ForceKind = "gravity" | "normal" | "friction" | "tension" | "applied" | "other";

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function numOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** 力的种类：优先 role；role 认不出时再用 label 的单字母/中文。 */
function forceKindOf(role: string | undefined, label: string | undefined): ForceKind {
  const roleText = (role ?? "").toLowerCase();
  const labelText = (label ?? "").toLowerCase();
  const matchRole = (pattern: RegExp) => pattern.test(roleText);
  const matchAny = (pattern: RegExp) => matchRole(pattern) || pattern.test(labelText);
  // role 明确时以 role 为准，避免「applied + label F」被当成摩擦力。
  if (matchRole(/gravity|weight|重力/)) return "gravity";
  if (matchRole(/normal|support|支持力/)) return "normal";
  if (matchRole(/friction|摩擦/)) return "friction";
  if (matchRole(/tension|拉力|绳/)) return "tension";
  if (matchRole(/applied|push|pull|推力|外力/)) return "applied";
  if (matchAny(/gravity|weight|重力|^g$|^w$/)) return "gravity";
  if (matchAny(/normal|support|支持力|^n$/)) return "normal";
  if (matchAny(/friction|摩擦|^f$/)) return "friction";
  if (matchAny(/tension|拉力|绳|^t$/)) return "tension";
  return "other";
}

/** 屏幕坐标角度规范化到 [0, 360)。 */
function normalizeAngle(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

/** 两个角度之差（0～180）。 */
function angleDistance(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function unitVector(angleDeg: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: Math.cos(rad), y: Math.sin(rad) };
}

function defaultLabel(kind: ForceKind): string | undefined {
  switch (kind) {
    case "gravity":
      return "G";
    case "normal":
      return "N";
    case "friction":
      return "f";
    case "tension":
      return "T";
    case "applied":
      return "F";
    default:
      return undefined;
  }
}

export interface CompiledMechanicsFigure {
  spec?: DiagramSpec;
  diagnostics: Diagnostic[];
}

/**
 * FigurePlan → 受力示意图。
 * 结构错误（没有物体 / 没有力 / 未知符号 / 力的方向缺失或大小非正）→ 不产出 spec，让 composition 退回文字。
 */
export function compileMechanicsFigure(plan: FigurePlan): CompiledMechanicsFigure {
  const diagnostics: Diagnostic[] = [];
  // 多学科同课时计划可能混入电路实体：只保留力学符号，未知符号给警告但不阻断。
  const entities = plan.entities.filter((entity) => !entity.symbol || Boolean(mechanicsSymbols[entity.symbol]));
  for (const entity of plan.entities) {
    if (entity.symbol && !mechanicsSymbols[entity.symbol]) {
      diagnostics.push({
        code: "MECHANICS_UNKNOWN_SYMBOL",
        severity: "warning",
        message: `已忽略非力学符号：${entity.symbol}`,
        targetRef: entity.id,
      });
    }
  }

  const body = entities.find((entity) => entity.symbol === "block" || entity.symbol === "wheel");
  if (!body) {
    diagnostics.push({ code: "MECHANICS_NO_BODY", severity: "error", message: "受力图缺少受力物体（block / wheel）" });
  }

  const support = entities.find((entity) => entity.symbol === "ground" || entity.symbol === "incline");
  const inclineAngle = support?.symbol === "incline" ? numOf(support.data?.rotate) ?? numOf(support.data?.angle) ?? 0 : 0;

  const forceEntities = entities.filter((entity) => entity.symbol === "forceArrow");
  if (forceEntities.length === 0) {
    diagnostics.push({ code: "MECHANICS_NO_FORCES", severity: "error", message: "受力图至少要有一个力（forceArrow）" });
  }

  const forces = forceEntities.flatMap((entity) => {
    const kind = forceKindOf(textOf(entity.role), entity.label);
    const magnitude = numOf(entity.data?.magnitude) ?? numOf(entity.data?.scale) ?? 1;
    if (magnitude <= 0) {
      diagnostics.push({ code: "MECHANICS_INVALID_FORCE", severity: "error", message: `力 ${entity.id} 的大小必须为正`, targetRef: entity.id });
      return [];
    }
    const modelAngle = numOf(entity.data?.rotate) ?? numOf(entity.data?.angle);
    // 摩擦力必须沿接触面：模型给的角度接近平行就取平行方向，否则按静止斜面默认取「沿斜面向上」。
    const frictionAngle = (() => {
      const candidate = normalizeAngle(modelAngle ?? inclineAngle + 180);
      const surface = [normalizeAngle(inclineAngle), normalizeAngle(inclineAngle + 180)];
      const nearest = surface.reduce((best, current) => (angleDistance(candidate, current) < angleDistance(candidate, best) ? current : best), surface[0]!);
      return angleDistance(candidate, nearest) <= 30 ? nearest : normalizeAngle(inclineAngle + 180);
    })();
    const angle =
      kind === "gravity" ? 90 : kind === "normal" ? inclineAngle - 90 : kind === "friction" ? frictionAngle : modelAngle;
    if (angle === undefined) {
      diagnostics.push({
        code: "MECHANICS_FORCE_ANGLE",
        severity: "error",
        message: `力 ${entity.id} 需要给出方向（data.rotate，单位度）`,
        targetRef: entity.id,
      });
      return [];
    }
    const label = entity.label ?? defaultLabel(kind);
    return [{ id: entity.id, angle: normalizeAngle(angle), magnitude, ...(label ? { label } : {}) }];
  });

  if (diagnostics.some((diagnostic) => diagnostic.severity === "error" || diagnostic.severity === "blocking")) {
    return { diagnostics };
  }

  // 受力物体贴着接触面放：沿接触面法线（倾角 - 90°）抬半个物体高，方块随斜面转。
  const blockSize = numOf(body?.data?.size) ?? 40;
  const wheelRadius = numOf(body?.data?.radius) ?? 18;
  const bodyHalf = body?.symbol === "wheel" ? wheelRadius : blockSize / 2;
  const normal = unitVector(inclineAngle - 90);
  const bodyAt = support
    ? { x: MECHANICS_SUPPORT_AT.x + normal.x * bodyHalf, y: MECHANICS_SUPPORT_AT.y + normal.y * bodyHalf }
    : { x: MECHANICS_CANVAS.width / 2, y: MECHANICS_CANVAS.height / 2 };

  const diagram = mechanicsDiagram({
    ...MECHANICS_CANVAS,
    ...(body?.symbol === "block"
      ? { block: { id: body.id, at: bodyAt, size: blockSize, rotate: inclineAngle } }
      : body?.symbol === "wheel"
        ? { wheel: { id: body.id, at: bodyAt, radius: wheelRadius } }
        : {}),
    ...(support?.symbol === "incline"
      ? { incline: { angleDeg: inclineAngle, at: MECHANICS_SUPPORT_AT } }
      : { ground: support?.symbol === "ground" }),
    forces,
  });
  // 固定画布上留白过多，收紧到实际元件 + 标注，fill 放大才能把受力图真正放大。
  const spec = tightenDiagramSpec(diagram, mechanicsSymbols);
  diagnostics.push(...validateMechanics(spec, mechanicsSymbols));

  return diagnostics.some((diagnostic) => diagnostic.severity === "error" || diagnostic.severity === "blocking")
    ? { diagnostics }
    : { spec, diagnostics };
}

/** composition 的 props 构造：只处理 diagram + FigurePlan；结构错误时返回 undefined（退回文字）。 */
export function mechanicsComposeProps(plan: FigurePlan | undefined): Record<string, unknown> | undefined {
  if (!plan) return undefined;
  const compiled = compileMechanicsFigure(plan);
  return compiled.spec ? (compiled.spec as unknown as Record<string, unknown>) : undefined;
}

export const mechanicsDomainComposer: DomainComposer = {
  id: "mechanics",
  version: "1",
  layout: {
    id: "mechanics.layout",
    version: "1",
    // 受力图是幕内唯一主体：声明尽量填满，由布局放大。
    default: { template: "center", widthBudget: "viewport", contentFit: "fill" },
  },
  figureAliases: {
    gravity: ["重力"],
    normal: ["支持力"],
    friction: ["摩擦力"],
    tension: ["拉力"],
    applied: ["外力"],
  },
  composeProps(_beat, componentType, figurePlan) {
    if (componentType !== "diagram") return undefined;
    return mechanicsComposeProps(figurePlan);
  },
};

/** 力学讲解策略：非公式步骤使用受力示意图能力。 */
export const mechanicsDirectionPolicy: DirectionPolicy = {
  id: "mechanics.direction",
  version: "1",
  visualCapabilities: ["visual.diagram.mechanics"],
  limits: { maxBeatsPerScene: 8, maxScenes: 1 },
};

export const mechanicsDomainPack: DomainPack = {
  id: "mechanics",
  version: "1",
  direction: mechanicsDirectionPolicy,
  composition: mechanicsDomainComposer,
};
