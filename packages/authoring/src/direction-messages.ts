import type { RelationKind, Step } from "@aniany/contracts";

type Verdict = NonNullable<Step["verdict"]>;

/** 导演的措辞表：内容模型只给事实，标题与旁白按讲解语言取表。 */
export interface DirectionMessages {
  verdict: Record<Verdict, string>;
  optionHeading(label: string): string;
  reasonHeading(ordinal: number): string;
  conclusionHeading: string;
  knowledgeHeading: string;
  givenHeading: string;
  /** 读题旁白：不逐字念题干（常含公式与排版残留），有小问时说清本题要求。 */
  given(asks: string[]): string;
  answer(subject: string, body: string): string;
  /** 评判旁白：讨论对象（可无）+ 结论性质 + 理由。 */
  judged(verdict: Verdict, body: string, subject?: string): string;
  knowledgeIntro(labels: string[], truncated?: boolean): string;
  /** 逐条讲概念：名称 + 定义。 */
  concept(term: string, definition: string): string;
  summary: string;
  /** 复盘回顾各问结果：第一句前的引导语。 */
  recap(first: string): string;
  /** 关系类型 → 边上 / 图例的词；没有合适的词（如 other）就不给。 */
  relationKinds: Partial<Record<RelationKind, string>>;
}

const ZH: DirectionMessages = {
  verdict: { correct: "正确", incorrect: "错误", key: "关键条件", trap: "陷阱" },
  optionHeading: (label) => `选项 ${label}`,
  reasonHeading: (ordinal) => `分析 ${ordinal}`,
  conclusionHeading: "结论",
  knowledgeHeading: "知识关系",
  givenHeading: "题目",
  given: (asks) => (asks.length > 0 ? `先看题目。本题要求：${asks.join("、")}。` : "先看题目。"),
  answer: (subject, body) => `答案：${/[。.！!？?]$/.test(subject) ? subject : `${subject}。`}${body}`,
  judged(verdict, body, subject) {
    const said = ZH.verdict[verdict];
    return subject ? `${subject} ${said}：${body}` : `${said}：${body}`;
  },
  knowledgeIntro: (labels, truncated) => `本题涉及的概念：${labels.join("、")}${truncated ? " 等" : ""}。`,
  concept: (term, definition) => `${term}：${/[。.！!？?]$/.test(definition) ? definition : `${definition}。`}`,
  summary: "总结",
  recap: (first) => `最后回顾各问的结论。${first}`,
  relationKinds: { causes: "导致", transforms: "转化为", sequence: "接着", contains: "包含", depends: "依赖", contrasts: "对比" },
};

const TABLES: Record<string, DirectionMessages> = { zh: ZH };

/** 按语言取措辞表（取主语言，如 zh-CN → zh）；暂只有中文，其它语言回退中文。 */
export function messagesFor(language: string | undefined): DirectionMessages {
  const primary = (language ?? "zh").toLowerCase().split(/[-_]/)[0]!;
  return TABLES[primary] ?? ZH;
}
