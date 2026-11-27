import { createInteractionRegistry, type InteractionRegistry } from "./interaction";
import { CHOICE_DESCRIPTOR } from "./interaction-choice";
import { REVEAL_DESCRIPTOR } from "./interaction-reveal";
import { FILL_DESCRIPTOR } from "./interaction-fill";
import { DRAG_DESCRIPTOR } from "./interaction-drag";
import { MATCH_DESCRIPTOR } from "./interaction-match";
import { SLIDER_DESCRIPTOR } from "./interaction-slider";
import { TEXT_DESCRIPTOR } from "./interaction-text";

/** 已注册的交互 pattern：只能产出这里声明的 kind。 */
export const INTERACTION_REGISTRY: InteractionRegistry = createInteractionRegistry([
  REVEAL_DESCRIPTOR,
  CHOICE_DESCRIPTOR,
  SLIDER_DESCRIPTOR,
  FILL_DESCRIPTOR,
  MATCH_DESCRIPTOR,
  DRAG_DESCRIPTOR,
  TEXT_DESCRIPTOR,
]);

export function validateInteractionEnvelope(
  envelope: unknown,
  registry: InteractionRegistry = INTERACTION_REGISTRY
): ReturnType<InteractionRegistry["validate"]> {
  return registry.validate(envelope);
}
