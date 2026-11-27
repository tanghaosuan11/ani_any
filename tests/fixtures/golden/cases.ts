import type { ContentModel, KnowledgePack } from "@aniany/contracts";

/**
 * Golden corpus：手写的「问题 → 内容模型」案例，绕过 LLM 直接驱动 direction/composition/compile。
 * 用于确定性下游开发、回归测试与 LLM 抽取质量评估。
 */
export interface GoldenCase {
  id: string;
  question: string;
  knowledge: KnowledgePack;
  contentModel: ContentModel;
}

const solveFrame = {
  intent: "solve" as const,
  domainPackId: "algebra",
  contentKind: "computed" as const,
  audience: { language: "zh", level: "middle" },
  depth: "standard" as const,
  requiredCapabilities: ["visual.equation.transform"],
};

/** 案例 1：解一元一次方程（computed）。 */
export const linearEquation: GoldenCase = {
  id: "linear-equation",
  question: "解方程 2x + 3 = 7",
  knowledge: {
    id: "kp-linear-eq",
    concepts: [
      { id: "c-equation", term: "方程" },
      { id: "c-variable", term: "未知数" },
      { id: "c-balance", term: "等式平衡" },
    ],
    claims: [
      { id: "claim-given", text: "2x + 3 = 7", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-moved", text: "2x = 7 - 3", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-simplified", text: "2x = 4", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-answer", text: "x = 2", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
    ],
    relations: [
      { id: "r1", kind: "contains", fromRef: "c-equation", toRef: "c-variable" },
      { id: "r2", kind: "next-step", fromRef: "claim-given", toRef: "claim-moved" },
    ],
    uncertainties: [],
    frame: solveFrame,
    modelProvenance: { provider: "golden", model: "golden", promptVersion: "golden-1" },
  },
  contentModel: {
    schemaVersion: "content-model/1",
    id: "cm-linear-eq",
    kind: "computed",
    frame: solveFrame,
    sourceRefs: ["src-linear-eq"],
    entities: [
      { id: "e-equation", kind: "concept", label: "方程" },
      { id: "e-x", kind: "variable", label: "x" },
    ],
    claims: [{ id: "claim-given" }, { id: "claim-answer" }],
    relations: [{ id: "r1" }],
    steps: [
      { id: "s1", title: "观察方程", description: "这是一个方程：2x + 3 = 7。", formula: "2x + 3 = 7" },
      {
        id: "s2",
        title: "移项",
        description: "两边同时减去 3，得到 2x = 7 - 3。",
        formula: "2x = 7 - 3",
        transform: {
          mapping: [
            { from: "2x", to: "2x", kind: "same" },
            { from: "+3", to: "-3", kind: "sign-flip" },
            { from: "7", to: "7", kind: "same" },
          ],
        },
      },
      {
        id: "s3",
        title: "化简",
        description: "右边 7 - 3 = 4，所以 2x = 4。",
        formula: "2x = 4",
        transform: {
          mapping: [
            { from: "2x", to: "2x", kind: "same" },
            { from: "7", to: "4", kind: "combine" },
            { from: "-3", to: "", kind: "vanished" },
          ],
        },
      },
      {
        id: "s4",
        title: "求解",
        description: "两边同时除以 2，得到 x = 2。",
        formula: "x = 2",
        transform: {
          mapping: [
            { from: "2x", to: "x", kind: "divide" },
            { from: "4", to: "2", kind: "divide" },
          ],
        },
      },
      { id: "s5", title: "验证", description: "把 x = 2 代回方程，2 × 2 + 3 = 7，成立。", formula: "2 \\times 2 + 3 = 7" },
    ],
    target: { id: "claim-answer", description: "x = 2" },
    assumptions: [],
    uncertainties: [],
  },
};

/** 案例 2：自由落体（computed，物理）。 */
export const freeFall: GoldenCase = {
  id: "free-fall",
  question: "一个物体从静止开始自由下落，2 秒后下落了多少米？",
  knowledge: {
    id: "kp-free-fall",
    concepts: [
      { id: "c-freefall", term: "自由落体" },
      { id: "c-gravity", term: "重力加速度" },
    ],
    claims: [
      { id: "claim-v0", text: "初速度 v0 = 0", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-g", text: "重力加速度 g = 9.8 m/s²", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-formula", text: "位移公式 s = ½gt²", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-answer", text: "s = 19.6 米", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
    ],
    relations: [
      { id: "r1", kind: "uses", fromRef: "claim-formula", toRef: "claim-g" },
    ],
    uncertainties: [],
    frame: {
      intent: "solve",
      domainPackId: "physics",
      contentKind: "computed",
      audience: { language: "zh", level: "high" },
      depth: "standard",
      requiredCapabilities: ["visual.formula"],
    },
    modelProvenance: { provider: "golden", model: "golden", promptVersion: "golden-1" },
  },
  contentModel: {
    schemaVersion: "content-model/1",
    id: "cm-free-fall",
    kind: "computed",
    frame: {
      intent: "solve",
      domainPackId: "physics",
      contentKind: "computed",
      audience: { language: "zh", level: "high" },
      depth: "standard",
      requiredCapabilities: ["visual.formula"],
    },
    sourceRefs: ["src-free-fall"],
    entities: [
      { id: "e-g", kind: "constant", label: "g" },
      { id: "e-t", kind: "variable", label: "t" },
      { id: "e-s", kind: "variable", label: "s" },
    ],
    claims: [{ id: "claim-answer" }],
    relations: [{ id: "r1" }],
    steps: [
      { id: "s1", title: "识别运动", description: "物体从静止开始下落，做自由落体运动，初速度为 0。", formula: "v_0 = 0" },
      { id: "s2", title: "列出已知量", description: "已知初速度 v0 = 0，时间 t = 2 秒，重力加速度 g = 9.8 米每二次方秒。", formula: "t = 2,\\ g = 9.8" },
      { id: "s3", title: "选择公式", description: "自由落体位移公式是 s = 二分之一 g t 平方。", formula: "s = \\frac{1}{2} g t^2" },
      { id: "s4", title: "代入计算", description: "代入得 s = 0.5 × 9.8 × 4 = 19.6 米。", formula: "s = 0.5 \\times 9.8 \\times 4 = 19.6" },
      { id: "s5", title: "得出结果", description: "所以物体 2 秒后下落了 19.6 米。", formula: "s = 19.6" },
    ],
    target: { id: "claim-answer", description: "s = 19.6 米" },
    assumptions: [{ id: "a1", text: "忽略空气阻力", severity: "info" }],
    uncertainties: [],
  },
};

/** 案例 3：勾股定理（solve/computed，几何）。 */
export const pythagoras: GoldenCase = {
  id: "pythagoras",
  question: "直角三角形两条直角边分别是 3 和 4，求斜边长？",
  knowledge: {
    id: "kp-pythagoras",
    concepts: [
      { id: "c-right-triangle", term: "直角三角形" },
      { id: "c-pythagorean", term: "勾股定理" },
    ],
    claims: [
      { id: "claim-a", text: "直角边 a = 3", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-b", text: "直角边 b = 4", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-theorem", text: "c² = a² + b²", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-answer", text: "斜边 c = 5", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
    ],
    relations: [{ id: "r1", kind: "applies", fromRef: "claim-theorem", toRef: "c-right-triangle" }],
    uncertainties: [],
    frame: {
      intent: "solve",
      domainPackId: "geometry",
      contentKind: "computed",
      audience: { language: "zh", level: "middle" },
      depth: "standard",
      requiredCapabilities: ["visual.equation.transform"],
    },
    modelProvenance: { provider: "golden", model: "golden", promptVersion: "golden-1" },
  },
  contentModel: {
    schemaVersion: "content-model/1",
    id: "cm-pythagoras",
    kind: "computed",
    frame: {
      intent: "solve",
      domainPackId: "geometry",
      contentKind: "computed",
      audience: { language: "zh", level: "middle" },
      depth: "standard",
      requiredCapabilities: ["visual.equation.transform"],
    },
    sourceRefs: ["src-pythagoras"],
    entities: [
      { id: "e-a", kind: "variable", label: "a" },
      { id: "e-b", kind: "variable", label: "b" },
      { id: "e-c", kind: "variable", label: "c" },
    ],
    claims: [{ id: "claim-answer" }],
    relations: [{ id: "r1" }],
    steps: [
      { id: "s1", title: "识别图形", description: "这是一个直角三角形，两条直角边分别是 3 和 4。", formula: "a = 3,\\ b = 4" },
      { id: "s2", title: "写出定理", description: "勾股定理：斜边 c 的平方等于两直角边平方和。", formula: "c^2 = a^2 + b^2" },
      { id: "s3", title: "代入数值", description: "c 的平方 = 3 的平方 + 4 的平方 = 9 + 16。", formula: "c^2 = 3^2 + 4^2 = 9 + 16" },
      { id: "s4", title: "计算", description: "c 的平方 = 25。", formula: "c^2 = 25" },
      { id: "s5", title: "得出结果", description: "所以斜边 c = 5。", formula: "c = 5" },
    ],
    target: { id: "claim-answer", description: "斜边 c = 5" },
    assumptions: [],
    uncertainties: [],
  },
};

/** 案例 4：分数比较（compare/computed，数学）。 */
export const fractionCompare: GoldenCase = {
  id: "fraction-compare",
  question: "比较 1/2 和 1/3 哪个大？",
  knowledge: {
    id: "kp-fraction-compare",
    concepts: [
      { id: "c-fraction", term: "分数" },
      { id: "c-denominator", term: "分母" },
    ],
    claims: [
      { id: "claim-half", text: "1/2 = 3/6", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-third", text: "1/3 = 2/6", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
      { id: "claim-answer", text: "1/2 > 1/3", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
    ],
    relations: [],
    uncertainties: [],
    frame: {
      intent: "compare",
      domainPackId: "algebra",
      contentKind: "computed",
      audience: { language: "zh", level: "middle" },
      depth: "standard",
      requiredCapabilities: ["visual.equation.transform"],
    },
    modelProvenance: { provider: "golden", model: "golden", promptVersion: "golden-1" },
  },
  contentModel: {
    schemaVersion: "content-model/1",
    id: "cm-fraction-compare",
    kind: "computed",
    frame: {
      intent: "compare",
      domainPackId: "algebra",
      contentKind: "computed",
      audience: { language: "zh", level: "middle" },
      depth: "standard",
      requiredCapabilities: ["visual.equation.transform"],
    },
    sourceRefs: ["src-fraction-compare"],
    entities: [
      { id: "e-half", kind: "value", label: "1/2" },
      { id: "e-third", kind: "value", label: "1/3" },
    ],
    claims: [{ id: "claim-answer" }],
    relations: [],
    steps: [
      { id: "s1", title: "观察分数", description: "要比较的两个分数是 1/2 和 1/3。", formula: "\\frac{1}{2}\\ \\text{vs}\\ \\frac{1}{3}" },
      { id: "s2", title: "通分", description: "把两个分数通分到相同的分母 6。", formula: "\\frac{1}{2} = \\frac{3}{6},\\ \\frac{1}{3} = \\frac{2}{6}" },
      { id: "s3", title: "比较分子", description: "1/2 等于 3/6，1/3 等于 2/6，3 比 2 大。", formula: "\\frac{3}{6} > \\frac{2}{6}" },
      { id: "s4", title: "得出结论", description: "所以 1/2 大于 1/3。", formula: "\\frac{1}{2} > \\frac{1}{3}" },
    ],
    target: { id: "claim-answer", description: "1/2 > 1/3" },
    assumptions: [],
    uncertainties: [],
  },
};

/** 案例 5：光合作用（explain/procedural，生物，纯文字流程）。 */
export const photosynthesis: GoldenCase = {
  id: "photosynthesis",
  question: "光合作用的过程是怎样的？",
  knowledge: {
    id: "kp-photosynthesis",
    concepts: [
      { id: "c-photosynthesis", term: "光合作用" },
      { id: "c-chloroplast", term: "叶绿体" },
    ],
    claims: [
      { id: "claim-light", text: "光合作用需要光", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
      { id: "claim-input", text: "原料是水和二氧化碳", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
      { id: "claim-output", text: "产物是糖和氧气", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
    ],
    relations: [
      { id: "r1", kind: "part-of", fromRef: "c-chloroplast", toRef: "c-photosynthesis" },
    ],
    uncertainties: [],
    frame: {
      intent: "explain",
      domainPackId: "biology",
      contentKind: "procedural",
      audience: { language: "zh", level: "middle" },
      depth: "standard",
      requiredCapabilities: ["visual.text"],
    },
    modelProvenance: { provider: "golden", model: "golden", promptVersion: "golden-1" },
  },
  contentModel: {
    schemaVersion: "content-model/1",
    id: "cm-photosynthesis",
    kind: "procedural",
    frame: {
      intent: "explain",
      domainPackId: "biology",
      contentKind: "procedural",
      audience: { language: "zh", level: "middle" },
      depth: "standard",
      requiredCapabilities: ["visual.text"],
    },
    sourceRefs: ["src-photosynthesis"],
    entities: [
      { id: "e-light", kind: "concept", label: "光" },
      { id: "e-chloroplast", kind: "concept", label: "叶绿体" },
      { id: "e-water", kind: "concept", label: "水" },
      { id: "e-co2", kind: "concept", label: "二氧化碳" },
    ],
    claims: [{ id: "claim-output" }],
    relations: [{ id: "r1" }],
    steps: [
      { id: "s1", title: "认识光合作用", description: "光合作用是植物把光能转化为化学能的过程。" },
      { id: "s2", title: "吸收光能", description: "阳光照射叶子，叶绿体吸收光能。" },
      { id: "s3", title: "转化原料", description: "叶绿体利用光能，把水和二氧化碳转化成有机物。" },
      { id: "s4", title: "释放产物", description: "产生糖类储存能量，同时释放出氧气。" },
      { id: "s5", title: "总结", description: "光合作用就是把光能、水和二氧化碳，变成糖和氧气。" },
    ],
    target: { id: "claim-output", description: "产物是糖和氧气" },
    assumptions: [],
    uncertainties: [],
  },
};

export const goldenCases: readonly GoldenCase[] = [linearEquation, freeFall, pythagoras, fractionCompare, photosynthesis];
