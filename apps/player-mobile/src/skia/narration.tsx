import React, { useMemo } from "react";
import { Group, Paragraph, RoundedRect, Skia } from "@shopify/react-native-skia";
import { SUBTITLE_LAYOUT, narrationFontFit, resolveNarrationStyle, type Theme } from "@aniany/runtime";
import { FONT_FAMILY } from "../theme";

/** 字幕：屏幕空间，版式与颜色取自 runtime 的 SUBTITLE_LAYOUT / resolveNarrationStyle。 */
export function Narration({
  text,
  theme,
  uiScale,
  viewport,
}: {
  text: string;
  theme: Theme;
  uiScale: number;
  viewport: { width: number; height: number };
}): React.JSX.Element | null {
  const style = useMemo(() => resolveNarrationStyle(theme, uiScale), [theme, uiScale]);
  const fontSize = style.fontSize ?? 24;
  const fittedSize = narrationFontFit(text, fontSize, viewport.width);
  const maxWidth = Math.max(1, viewport.width * SUBTITLE_LAYOUT.maxWidthRatio);

  const paragraph = useMemo(() => {
    const builder = Skia.ParagraphBuilder.Make({ textStyle: { fontFamilies: FONT_FAMILY.split(",").map((s) => s.trim()) } });
    builder.pushStyle({
      fontFamilies: FONT_FAMILY.split(",").map((s) => s.trim()),
      fontSize: fittedSize,
      color: Skia.Color(style.color ?? "#f7f4ec"),
    });
    builder.addText(text);
    builder.pop();
    const p = builder.build();
    p.layout(maxWidth);
    return p;
  }, [text, fittedSize, style.color, maxWidth]);

  if (text.length === 0) return null;

  const padX = SUBTITLE_LAYOUT.padding.x * fittedSize;
  const padY = SUBTITLE_LAYOUT.padding.y * fittedSize;
  const textWidth = Math.max(1, paragraph.getLongestLine());
  const boxWidth = Math.min(maxWidth, textWidth + padX * 2);
  const boxHeight = paragraph.getHeight() + padY * 2;
  const bottom = SUBTITLE_LAYOUT.bottomRatio * viewport.height;
  const boxY = viewport.height - bottom - boxHeight;
  const boxX = (viewport.width - boxWidth) / 2;

  return (
    <Group>
      {style.background ? (
        <RoundedRect
          x={boxX}
          y={boxY}
          width={boxWidth}
          height={boxHeight}
          r={SUBTITLE_LAYOUT.radius * fittedSize}
          color={style.background}
        />
      ) : null}
      <Paragraph paragraph={paragraph} x={boxX + padX} y={boxY + padY} width={maxWidth} />
    </Group>
  );
}
