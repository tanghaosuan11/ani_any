/**
 * 设计规则的阈值。调参改这里，不要改布局或渲染里的魔数。
 * 每条规则的执行点与现状见 docs/design-system.md。
 */

/**
 * 一行最多多少个「汉字宽度」。西文按字宽折算（0.6em），所以这是宽度而不是字数。
 * 42 是当前 1920×1080 画布下的实际值（安全区宽 1690 ÷ 1.44 ≈ 1173，再除以正文 28），
 * 也就是说这一版是「不改现状」的上限；往下调会立刻收窄所有正文栏。
 */
export const LINE_CHARS_MAX = 42;

/** 正文 token（text.body）的字号下限，基准画布单位。 */
export const BODY_FONT_MIN = 28;

/** 一个文本块最多几行（compile 已按行拆节点，行数可数）。 */
export const TEXT_LINES_MAX = 6;

/**
 * 示意图描边的最小宽度，基准单位。分两档：轮廓 2、内部细节（轮辐 / 地面斜线）1.5。
 * 不设 2 是因为细节线到 2 就糊成一团；1 在 1920 画布上只有 1.4px，等于没有。
 */
export const STROKE_WIDTH_MIN = 1.5;

/** 交互命中区短边下限，视口像素（1920 宽画布下约等于 44 CSS px）。 */
export const HIT_AREA_MIN = 66;

/** 字幕优先保持单行；放不下时最多缩到这个比例，再靠换行（最多两行）放下。 */
export const NARRATION_FIT_MIN = 0.5;
