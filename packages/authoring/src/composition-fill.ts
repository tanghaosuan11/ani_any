import type { ContentModel, DirectionPlan, FillInteraction } from "@aniany/contracts";

/** 最终答案事实 → 场景填空：问在结论前一步。 */

type ScenePlan = DirectionPlan["scenes"][number];

/** 常见单位后缀；只剥离白名单，避免把 2x 里的 x 当成单位。 */
const UNIT_PATTERN =
  /^(?:%|°(?:C|F)?|(?:mm|cm|dm|km|m|ms|s|min|h|g|kg|mg|t|N|kN|J|kJ|W|kW|V|mV|A|mA|Ω|Pa|kPa|MPa|mol|L|mL|Hz|kHz)(?:\/[A-Za-z²³]+)?(?:[²³])?)$/;

/** 答案主体：优先取等号右侧；数字结果再剥掉单位，填空题只比较数值。 */
function answerPreview(answer: string): { value: string; unit?: string; numeric: boolean; keypad: boolean } {
  const equals = answer.lastIndexOf("=");
  const right = (equalsCount(answer) === 1 ? answer.slice(answer.indexOf("=") + 1) : answer).trim();
  const unitMatch = right.match(/^([+-]?\d+(?:\.\d+)?)\s*([^\s].*)$/);
  const unit = unitMatch && UNIT_PATTERN.test(unitMatch[2]!.trim()) ? unitMatch[2]!.trim() : undefined;
  const value = unit && unitMatch ? unitMatch[1]! : right;
  const numeric = value.length > 0 && Number.isFinite(Number(value));
  const keypad = !numeric && /[=<>+×÷^√π/]/.test(value);
  return { value, ...(unit ? { unit } : {}), numeric, keypad };
}

function equalsCount(answer: string): number {
  return answer.match(/=/g)?.length ?? 0;
}

function answerVariants(answer: string): string[] {
  const raw = answer.trim();
  const variants = new Set<string>([raw, raw.replace(/\s+/g, " "), raw.replace(/\s*=\s*/g, "=")]);
  if (equalsCount(raw) === 1) {
    const right = raw.slice(raw.indexOf("=") + 1).trim();
    if (right.length > 0) {
      variants.add(right);
      variants.add(right.replace(/\s+/g, ""));
    }
  }
  return [...variants].filter((value) => value.length > 0 && value.length <= 24);
}

/** 「x = 3，y = 2」这类多答案文本 → 多空；标签必须是简单量名，避免把方程本身拆成答案。 */
function answerParts(answer: string): Array<{ label: string; answer: string }> | undefined {
  const segments = answer
    .split(/[，,；;]/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
  if (segments.length < 2) return undefined;
  const labelPattern = /^(?:[A-Za-z][A-Za-z0-9_]{0,15}|[\u4e00-\u9fa5]{1,6})$/;
  const parts = segments.map((segment) => {
    const equals = segment.indexOf("=");
    if (equals <= 0 || equalsCount(segment) !== 1) return undefined;
    const label = segment.slice(0, equals).trim();
    const value = segment.slice(equals + 1).trim();
    if (!labelPattern.test(label) || value.length === 0) return undefined;
    return { label, answer: value };
  });
  return parts.every((part): part is { label: string; answer: string } => part !== undefined) ? parts : undefined;
}

export function sceneFillInteraction(
  scenePlan: ScenePlan,
  contentModel: ContentModel,
  notes: string[],
  language = "zh"
): FillInteraction | undefined {
  const isFillIntent = (intent: ScenePlan["beats"][number]["interactionIntents"][number]) =>
    intent.learnerAction === "input" && intent.purpose === "check-understanding" && intent.requiredCapabilities.includes("interaction.fill");
  const beat = scenePlan.beats.find((candidate) => candidate.interactionIntents.some(isFillIntent));
  const intent = beat?.interactionIntents.find(isFillIntent);
  if (!beat || !intent) return undefined;

  const answer = contentModel.answer?.answer?.trim();
  if (!answer) {
    notes.push(`${scenePlan.id}：没有最终答案事实，跳过填空`);
    return undefined;
  }
  const explicitParts = (contentModel.answer?.parts ?? []).map((part) => ({ ...part, answer: part.answer.trim() })).filter((part) => part.answer.length > 0);
  const parts = explicitParts.length >= 2 ? explicitParts : answerParts(answer);
  if (!parts && equalsCount(answer) > 1) {
    notes.push(`${scenePlan.id}：最终答案含多个等号且无法拆成多个空，跳过填空`);
    return undefined;
  }
  if (parts && parts.length >= 2) {
    const blanks = parts.slice(0, 4).flatMap((part, index) => {
      const preview = answerPreview(part.answer);
      const answers = [...new Set([...answerVariants(part.answer), ...answerVariants(preview.value)])];
      if (answers.length === 0) return [];
      return [
        {
          id: `blank-${index + 1}`,
          ...(part.label?.trim() ? { label: part.label.trim() } : {}),
          input: preview.numeric ? ("number" as const) : ("text" as const),
          answers,
          ...(preview.unit ? { unit: preview.unit } : {}),
          ...(preview.keypad ? { keypad: true } : {}),
        },
      ];
    });
    if (blanks.length >= 2) {
      return {
        id: intent.id,
        kind: "fill",
        blanks,
        scoring: "partial",
        label: language.toLowerCase().startsWith("en") ? "Final answers" : "最终答案",
        pauseBeat: beat.id,
      };
    }
  }
  const preview = answerPreview(answer);
  const answers = [...new Set([...answerVariants(answer), ...answerVariants(preview.value)])];
  if (answers.length === 0) {
    notes.push(`${scenePlan.id}：最终答案过长，跳过填空`);
    return undefined;
  }
  return {
    id: intent.id,
    kind: "fill",
    input: preview.numeric ? "number" : "text",
    answers,
    label: language.toLowerCase().startsWith("en") ? "Final answer" : "最终答案",
    ...(preview.unit ? { unit: preview.unit } : {}),
    ...(preview.keypad ? { keypad: true } : {}),
    pauseBeat: beat.id,
  };
}
