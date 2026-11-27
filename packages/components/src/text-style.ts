import { z } from "zod";
import type { TextStyle } from "@aniany/contracts";
import { TEXT_TOKEN_SIZE, TYPE_SCALE } from "@aniany/core";

export const TextStylePropsSchema = z
  .object({
    styleToken: z.string().optional(),
    fontSize: z.number().optional(),
    weight: z.enum(["bold", "normal"]).optional(),
    colorToken: z.string().optional(),
    divider: z.boolean().optional(),
    textRole: z.string().optional(),
  })
  .passthrough();

export interface TextStyleProps {
  styleToken?: string;
  fontSize?: number;
  weight?: "bold" | "normal";
  colorToken?: string;
  divider?: boolean;
  textRole?: string;
}

export function fontSizeOfText(props: TextStyleProps, fallback: number = TYPE_SCALE.body): number {
  if (typeof props.fontSize === "number" && props.fontSize > 0) return props.fontSize;
  return (typeof props.styleToken === "string" ? TEXT_TOKEN_SIZE[props.styleToken] : undefined) ?? fallback;
}

export function colorTokenOfText(props: unknown, fallback: string): string {
  const value = (props as { colorToken?: unknown }).colorToken;
  return typeof value === "string" ? value : fallback;
}

export function textStyleOf(props: TextStyleProps, options: { divider?: boolean } = {}): TextStyle | undefined {
  const styleToken = typeof props.styleToken === "string" ? props.styleToken : undefined;
  const fontSize = typeof props.fontSize === "number" ? props.fontSize : undefined;
  const weight = props.weight === "bold" ? "bold" : props.weight === "normal" ? "normal" : undefined;
  const divider = options.divider === true && props.divider === true;
  if (styleToken === undefined && fontSize === undefined && weight === undefined && !divider) return undefined;
  return {
    ...(styleToken !== undefined ? { token: styleToken } : {}),
    ...(fontSize !== undefined ? { fontSize } : {}),
    ...(weight !== undefined ? { weight } : {}),
    ...(divider ? { divider: true } : {}),
  };
}
