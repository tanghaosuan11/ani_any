import React, { useMemo } from "react";
import { Platform } from "react-native";
import {
  DashPathEffect,
  FontWeight,
  Group,
  ImageSVG,
  LinearGradient,
  Oval,
  Paint,
  Paragraph,
  Path,
  Rect,
  RoundedRect,
  Shadow,
  Skia,
  TextDecoration,
  vec,
} from "@shopify/react-native-skia";
import type { KernelNode, Shape } from "@aniany/contracts";
import { nodeOpacity, ownTransform, resolvePaint, textBox, themeColors, wrapperTransform, type FramePlan, type ShadowValue, type Theme } from "@aniany/runtime";
import { matrixArray } from "./matrix";

/** 内核树 + FramePlan + 主题 → Skia 元素；只消费 runtime，不碰 playable 之外的阶段。 */

/**
 * 组不透明度语义：
 * - `layer`：saveLayer 后整体合成，与 Web（CSS 父级 opacity）一致，默认；
 * - `leaf`：把透明度乘进每个子图元，重叠处会变深，仅用于对照。
 */
export type OpacityMode = "layer" | "leaf";

/** clip 用的几何（text / image 不支持）。 */
function shapeToPath(shape: Shape): string | undefined {
  if (shape.kind === "path") return shape.d;
  if (shape.kind === "rect") {
    const { width: w, height: h } = shape.size;
    return `M0 0H${w}V${h}H0Z`;
  }
  if (shape.kind === "ellipse") {
    const rx = shape.size.width / 2;
    const ry = shape.size.height / 2;
    return `M0 ${ry}A${rx} ${ry} 0 1 0 ${rx * 2} ${ry}A${rx} ${ry} 0 1 0 0 ${ry}Z`;
  }
  return undefined;
}

export interface SceneProps {
  scene: KernelNode;
  ui?: KernelNode;
  frame: FramePlan;
  theme: Theme;
  opacity: OpacityMode;
}

/** 场景树 + 界面层；相机矩阵只作用于场景。 */
export function Scene({ scene, ui, frame, theme, opacity }: SceneProps): React.JSX.Element {
  const camera = frame.camera;
  return (
    <>
      <Group {...(camera ? { matrix: matrixArray(camera) } : {})}>
        <NodeView node={scene} frame={frame} theme={theme} opacity={opacity} />
      </Group>
      {ui ? <NodeView node={ui} frame={frame} theme={theme} opacity={opacity} /> : null}
    </>
  );
}

function NodeView({
  node,
  frame,
  theme,
  opacity,
  wrapped = false,
}: {
  node: KernelNode;
  frame: FramePlan;
  theme: Theme;
  opacity: OpacityMode;
  /** 外层 transform 包装已经吃掉这个节点的动画矩阵，这里不能再作用一次。 */
  wrapped?: boolean;
}): React.JSX.Element {
  if (node.kind === "transform") {
    // 动画矩阵优先：FramePlan 已经把它与内核基础矩阵合成好了（与 animationTargets 同一规则）。
    const childId = (node.child as { id?: string }).id;
    const matrix = wrapperTransform(frame, childId) ?? node.matrix;
    return (
      <Group matrix={matrixArray(matrix)}>
        <NodeView node={node.child} frame={frame} theme={theme} opacity={opacity} wrapped />
      </Group>
    );
  }

  if (node.kind === "group") {
    const alpha = nodeOpacity(frame, node);
    const clip = node.clip ? shapeToPath(node.clip) : undefined;
    const dim = alpha !== undefined && alpha < 1;
    const matrix = ownTransform(frame, node.id, wrapped);
    return (
      <Group
        {...(matrix ? { matrix: matrixArray(matrix) } : {})}
        {...(clip ? { clip } : {})}
        {...(dim ? (opacity === "layer" ? { layer: <Paint opacity={alpha} /> } : { opacity: alpha }) : {})}
      >
        {node.children.map((child, i) => (
          <NodeView key={i} node={child} frame={frame} theme={theme} opacity={opacity} />
        ))}
      </Group>
    );
  }

  return <LeafView node={node} frame={frame} theme={theme} wrapped={wrapped} />;
}

function LeafView({
  node,
  frame,
  theme,
  wrapped = false,
}: {
  node: Extract<KernelNode, { kind: "leaf" }>;
  frame: FramePlan;
  theme: Theme;
  wrapped?: boolean;
}): React.JSX.Element | null {
  const id = node.id;
  const state = id ? frame.nodes.get(id) : undefined;
  const matrix = ownTransform(frame, id, wrapped);

  const resolved = useMemo(() => resolvePaint(node.paint, theme), [node.paint, theme]);
  const colors = useMemo(() => themeColors(theme), [theme]);
  const highlight = state?.highlight;
  // 高亮只改已有画法的颜色（与 Web 一致，不凭空加描边）。
  const fill = highlight && resolved.fill ? colors.highlight : resolved.fill;
  const stroke = highlight && resolved.stroke ? colors.highlight : (resolved.stroke ?? colors.fallbackStroke);

  // 渐变按图元包围盒自上而下铺（与 Web 的 objectBoundingBox 一致），所以要拿到真实的 path 包围盒。
  const skPath = useMemo(() => {
    if (node.shape.kind !== "path") return null;
    const path = Skia.Path.MakeFromSVGString(node.shape.d);
    return path ? { path, box: path.computeTightBounds() } : null;
  }, [node.shape]);

  // CSS blur 半径 ≈ 2σ；Skia 的 DropShadow.blur 是 σ。
  const shadowNode = resolved.shadow ? (
    <Shadow dx={resolved.shadow.x} dy={resolved.shadow.y} blur={resolved.shadow.blur / 2} color={resolved.shadow.color} />
  ) : null;
  const gradientNode = (height: number, top = 0): React.JSX.Element | null =>
    resolved.gradient ? <LinearGradient start={vec(0, top)} end={vec(0, top + height)} colors={[...resolved.gradient]} /> : null;

  const shape = node.shape;
  let content: React.JSX.Element | null = null;

  if (shape.kind === "path") {
    content = skPath ? (
      <>
        {fill || resolved.gradient ? (
          <Path path={skPath.path} start={0} end={1} style="fill" color={fill ?? resolved.gradient![0]}>
            {gradientNode(skPath.box.height, skPath.box.y)}
            {shadowNode}
          </Path>
        ) : null}
        {resolved.hasStroke ? (
          <Path
            path={skPath.path}
            start={0}
            end={state?.draw ?? 1}
            style="stroke"
            color={stroke}
            strokeWidth={resolved.strokeWidth ?? 1}
            strokeJoin="round"
            strokeCap="round"
          >
            {resolved.dash ? <DashPathEffect intervals={resolved.dash} phase={state?.dashOffset ?? 0} /> : null}
          </Path>
        ) : null}
      </>
    ) : null;
  } else if (shape.kind === "rect") {
    content = (
      <>
        {fill || resolved.gradient ? (
          <RoundedRect
            x={0}
            y={0}
            width={shape.size.width}
            height={shape.size.height}
            r={shape.corner ?? 0}
            style="fill"
            color={fill ?? resolved.gradient![0]}
          >
            {gradientNode(shape.size.height)}
            {shadowNode}
          </RoundedRect>
        ) : null}
        {resolved.hasStroke ? (
          <RoundedRect
            x={0}
            y={0}
            width={shape.size.width}
            height={shape.size.height}
            r={shape.corner ?? 0}
            style="stroke"
            color={stroke}
            strokeWidth={resolved.strokeWidth ?? 1}
          />
        ) : null}
      </>
    );
  } else if (shape.kind === "ellipse") {
    content = (
      <>
        {fill || resolved.gradient ? (
          <Oval x={0} y={0} width={shape.size.width} height={shape.size.height} style="fill" color={fill ?? resolved.gradient![0]}>
            {gradientNode(shape.size.height)}
            {shadowNode}
          </Oval>
        ) : null}
        {resolved.hasStroke ? (
          <Oval
            x={0}
            y={0}
            width={shape.size.width}
            height={shape.size.height}
            style="stroke"
            color={stroke}
            strokeWidth={resolved.strokeWidth ?? 1}
          />
        ) : null}
      </>
    );
  } else if (shape.kind === "text") {
    content = (
      <TextLeaf
        shape={shape}
        theme={theme}
        color={fill ?? colors.fallbackStroke}
        underline={highlight === "underline"}
        shadow={resolved.shadow}
      />
    );
  } else if (shape.kind === "image") {
    // 公式退回 image 只剩两类：压平不了的内联 SVG（\text{中文} / \cancel / \color / \boxed），
    // 以及位图资产（当前链路没有，交给 preflight 报出）。
    content = <SvgImage assetRef={shape.assetRef} color={fill ?? colors.fallbackStroke} />;
  }

  if (!content) return null;

  const alpha = nodeOpacity(frame, node);
  // 叶子没有重叠子树：alpha 乘进 paint 就够了，不需要 saveLayer（低端 Android 上 saveLayer 很贵）。
  return (
    <Group
      {...(matrix ? { matrix: matrixArray(matrix) } : {})}
      {...(alpha !== undefined && alpha < 1 ? { opacity: alpha } : {})}
    >
      {content}
    </Group>
  );
}

/**
 * 断行在 compile 期完成（一行一个叶子）。这里用 SkParagraph：中英混排要逐字形回退，
 * 单字体画不了两套字。
 */
function TextLeaf({
  shape,
  theme,
  color,
  underline,
  shadow,
}: {
  shape: Extract<Shape, { kind: "text" }>;
  theme: Theme;
  color: string;
  underline: boolean;
  shadow?: ShadowValue;
}): React.JSX.Element {
  const box = useMemo(() => textBox(shape, theme, color), [shape, theme, color]);

  const paragraph = useMemo(() => {
    const builder = Skia.ParagraphBuilder.Make();
    builder.pushStyle({
      fontFamilies: box.families,
      fontSize: box.fontSize,
      heightMultiplier: box.lineHeight,
      halfLeading: true,
      color: Skia.Color(color),
      ...(box.weight === "bold" ? { fontStyle: { weight: FontWeight.Bold } } : {}),
      ...(underline ? { decoration: TextDecoration.Underline, decorationColor: Skia.Color(color) } : {}),
      ...(shadow
        ? { shadows: [{ color: Skia.Color(shadow.color), offset: { x: shadow.x, y: shadow.y }, blurRadius: shadow.blur }] }
        : {}),
    });
    builder.addText(box.text);
    builder.pop();
    const p = builder.build();
    // 单行文本：给足宽度，不做二次换行（换行是 compile 的职责）。
    p.layout(4096);
    return p;
  }, [box, underline, color, shadow]);

  // 标题分隔线：宽度跟随文本实际行宽（Web 用 border-bottom，语义相同）。
  const dividerNode = box.dividerColor ? (
    <Rect x={0} y={paragraph.getHeight() + 6} width={paragraph.getLongestLine()} height={2} color={box.dividerColor} />
  ) : null;

  return (
    <>
      <Paragraph paragraph={paragraph} x={0} y={0} width={4096} />
      {dividerNode}
    </>
  );
}

/**
 * 内联 SVG 兜底：`\text{中文}` / `\cancel` / `\color` / `\boxed` 这类带自身样式或真实文字的结构
 * 压平不成 path（会丢掉颜色/描边/文字），仍按图片画。
 *
 * 资产的惯例是「颜色交给渲染端」：compile 侧写 `currentColor`、字形 path 不带 fill。
 * Web 端靠 CSS 的 `color` 解析；这里在交给 SkSVG 之前补成主题色（SkSVG 不做 currentColor 继承）。
 *
 * 尺寸从 SVG 根节点的 width/height 取（MathJax 一定会写），不需要额外进合同。
 */
function SvgImage({ assetRef, color }: { assetRef: string; color: string }): React.JSX.Element | null {
  const parsed = useMemo(() => {
    if (!assetRef.startsWith("<svg")) return null;
    const svg = Skia.SVG.MakeFromString(paintSvg(assetRef, color), Skia.FontMgr.System());
    if (!svg) return null;
    const width = Number(/width="([-\d.eE+]+)"/.exec(assetRef)?.[1] ?? 0);
    const height = Number(/height="([-\d.eE+]+)"/.exec(assetRef)?.[1] ?? 0);
    return width > 0 && height > 0 ? { svg, width, height } : null;
  }, [assetRef, color]);

  if (!parsed) return null;
  return <ImageSVG svg={parsed.svg} x={0} y={0} width={parsed.width} height={parsed.height} />;
}

/** `<text>` 里的字形由系统字体解析；MathJax 写的是 font-family="serif"（通常没有中文），
 *  换成平台自带的中文字体族，中英混排都能出字。 */
const SVG_TEXT_FONT = Platform.OS === "ios" ? "PingFang SC" : "Noto Sans CJK SC";

/** 把「渲染端负责的颜色」补进 SVG 字符串：替换 currentColor、给缺 fill/stroke 的图元补上。 */
function paintSvg(source: string, color: string): string {
  return source
    .replace(/currentColor/g, color)
    .replace(/font-family="[^"]*"/g, `font-family="${SVG_TEXT_FONT}"`)
    .replace(/<(path|rect|line|polygon|polyline|text)\b([^>]*)>/g, (match, tag: string, attrs: string) => {
      let next = attrs;
      if (!/\sfill="/.test(next)) next = ` fill="${color}"${next}`;
      if (/\sstroke-width="/.test(next) && !/\sstroke="/.test(next)) next = ` stroke="${color}"${next}`;
      return `<${tag}${next}>`;
    });
}
