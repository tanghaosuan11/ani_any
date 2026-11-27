import { describe, expect, it } from "vitest";
import type { ContentModel, KnowledgePack, Step } from "@aniany/contracts";
import { comparisonTable } from "../src/content-model-comparison";

const concepts = [
  { id: "li", term: "锂电池" },
  { id: "lead", term: "铅酸电池" },
  { id: "na", term: "钠离子电池" },
  { id: "energy", term: "能量密度" },
  { id: "cycle", term: "循环寿命" },
  { id: "cost", term: "成本" },
  { id: "safety", term: "安全性" },
  { id: "low", term: "低温性能" },
  { id: "maturity", term: "产业链成熟度" },
];
const claims = [
  { id: "c1", text: "锂电池的能量密度通常较高、循环寿命较长。" },
  { id: "c2", text: "锂电池成本相对较高，且存在热失控风险。" },
  { id: "c3", text: "铅酸电池成本低、技术成熟。" },
  { id: "c4", text: "铅酸电池能量密度低、循环寿命相对较短。" },
  { id: "c5", text: "钠离子电池成本潜力较大，并通常在低温和安全性方面具有相对优势。" },
  { id: "c6", text: "钠离子电池能量密度通常低于锂电池，产业链成熟度仍在提升。" },
];
const knowledge = { claims } as unknown as KnowledgePack;
const descriptions: Record<string, string> = {
  safety: "电池在滥用、过热、过充等条件下避免热失控、起火或爆炸的能力。",
  maturity: "材料供应、制造工艺、设备、回收和应用生态的成熟程度。",
};
const entities = concepts.map((concept) => ({ id: concept.id, kind: "concept" as const, label: concept.term, ...(descriptions[concept.id] ? { description: descriptions[concept.id] } : {}) }));
const relations: ContentModel["relations"] = [
  { id: "r1", kind: "contrasts", fromRef: "li", toRef: "lead" },
  { id: "r2", kind: "contrasts", fromRef: "li", toRef: "na" },
];
const steps: Step[] = [
  { id: "s1", kind: "reason", description: "比较电池应综合能量密度、循环寿命、成本、安全性、低温性能和产业链成熟度。" },
  { id: "s2", kind: "reason", description: "锂电池的主要优势是能量密度高；主要短板是成本较高。" },
  { id: "s3", kind: "reason", description: "铅酸电池的主要优势是成本低；主要短板是能量密度低。" },
  { id: "s4", kind: "reason", description: "钠离子电池的主要优势是成本潜力大；主要短板是能量密度偏低。" },
];

describe("对比矩阵事实", () => {
  it("按对象与维度抽取要点", () => {
    const table = comparisonTable(knowledge, entities, relations, steps)!;
    expect(table.dimensions).toEqual(["能量密度", "循环寿命", "成本", "安全性", "低温性能", "产业链成熟度"]);
    expect(table.columns.map((column) => column.label)).toEqual(["锂电池", "铅酸电池", "钠离子电池"]);
    const sodium = table.columns[2]!;
    expect(sodium.values).toEqual(
      expect.arrayContaining([
        { dimension: "能量密度", text: "低于锂电池", claimRefs: ["c6"] },
        { dimension: "安全性", text: "优势", claimRefs: ["c5"] },
      ])
    );
    expect(table.columns[0]!.values).toEqual(expect.arrayContaining([{ dimension: "安全性", text: "风险", claimRefs: ["c2"] }]));
    expect(table.columns[1]!.values).toEqual(expect.arrayContaining([{ dimension: "产业链成熟度", text: "成熟", claimRefs: ["c3"] }]));
  });

  it("事实不足时不生成矩阵", () => {
    expect(comparisonTable({ claims: claims.slice(0, 1) } as unknown as KnowledgePack, entities, [], steps)).toBeUndefined();
  });
});

describe("对比矩阵边界", () => {
  const edgeEntities = [
    { id: "jia", kind: "concept" as const, label: "甲公司" },
    { id: "yi", kind: "concept" as const, label: "乙公司" },
    { id: "growth_rev", kind: "concept" as const, label: "营收增长", description: "收入增长的速度。" },
    { id: "growth_profit", kind: "concept" as const, label: "利润增长", description: "利润增长的速度。" },
    { id: "margin", kind: "concept" as const, label: "毛利率", description: "毛利占收入的比例。" },
  ];
  const edgeClaims = [
    { id: "e1", text: "甲公司营收增长5%。" },
    { id: "e2", text: "乙公司利润增长3%。" },
    { id: "e3", text: "甲公司增长很快。" },
    { id: "e4", text: "甲公司毛利率若达到20%则扩产。" },
    { id: "e5", text: "乙公司毛利率为0%。" },
    { id: "e6", text: "甲公司毛利率未披露。" },
  ];
  const edgeSteps: Step[] = [
    { id: "s0", kind: "reason", description: "比较维度：营收增长、利润增长、毛利率。" },
    { id: "s1", kind: "reason", description: "甲公司营收增长5%。" },
    { id: "s2", kind: "reason", description: "乙公司利润增长3%。" },
  ];
  const table = () => comparisonTable({ claims: edgeClaims } as unknown as KnowledgePack, edgeEntities, [], edgeSteps)!;

  it("共用别名不产生维度值", () => {
    const jia = table().columns.find((column) => column.label === "甲公司")!;
    const yi = table().columns.find((column) => column.label === "乙公司")!;
    expect(jia.values.find((value) => value.dimension === "营收增长")?.text).toBe("5%");
    expect(yi.values.find((value) => value.dimension === "利润增长")?.text).toBe("3%");
    expect(jia.values.find((value) => value.dimension === "利润增长")).toBeUndefined();
  });

  it("条件句和未披露不入表", () => {
    const jia = table().columns.find((column) => column.label === "甲公司")!;
    expect(jia.values.find((value) => value.dimension === "毛利率")).toBeUndefined();
  });

  it("显式零保留", () => {
    const yi = table().columns.find((column) => column.label === "乙公司")!;
    expect(yi.values.find((value) => value.dimension === "毛利率")?.text).toBe("0%");
  });
});

describe("对比矩阵对象识别", () => {
  it("对象从 claim 主语识别", () => {
    const entities = [
      { id: "li", kind: "concept" as const, label: "锂离子电池" },
      { id: "lead", kind: "concept" as const, label: "铅酸电池" },
      { id: "energy", kind: "concept" as const, label: "能量密度", description: "单位质量储存的能量。" },
      { id: "cycle", kind: "concept" as const, label: "循环寿命", description: "可完成的充放电循环次数。" },
    ];
    const knowledge = {
      claims: [
        { id: "k1", text: "锂离子电池能量密度最高。" },
        { id: "k2", text: "铅酸电池能量密度最低。" },
        { id: "k3", text: "锂离子电池循环寿命最长。" },
        { id: "k4", text: "铅酸电池循环寿命最短。" },
      ],
    } as unknown as KnowledgePack;
    const steps: Step[] = [
      { id: "s1", kind: "reason", description: "能量密度决定了同样重量能装多少电。" },
      { id: "s2", kind: "reason", description: "循环寿命按深循环次数比较。" },
    ];
    const table = comparisonTable(knowledge, entities, [], steps)!;
    expect(table.columns.map((column) => column.label)).toEqual(["锂离子电池", "铅酸电池"]);
    expect(table.dimensions).toEqual(["能量密度", "循环寿命"]);
  });
});

describe("对比矩阵值清洗", () => {
  const entities = [
    { id: "li", kind: "concept" as const, label: "锂电池" },
    { id: "lead", kind: "concept" as const, label: "铅酸电池" },
    { id: "energy", kind: "concept" as const, label: "能量密度", description: "单位质量储存的能量（Wh/kg）。" },
    { id: "cost", kind: "concept" as const, label: "度电成本", description: "每千瓦时储能摊到的成本。" },
    { id: "safety", kind: "concept" as const, label: "安全性", description: "避免热失控、起火或爆炸的能力。" },
    { id: "resource", kind: "concept" as const, label: "资源丰度与供应链", description: "关键原料的地壳丰度与产业链成熟度。" },
  ];
  const relations: ContentModel["relations"] = [{ id: "r1", kind: "contrasts", fromRef: "li", toRef: "lead" }];
  const tableOf = (claims: { id: string; text: string }[], dimensions: string[]) =>
    comparisonTable(
      { claims } as unknown as KnowledgePack,
      entities,
      relations,
      [{ id: "s1", kind: "reason", description: `比较维度：${dimensions.join("、")}。` }]
    )!;

  it("单位别名不进入单元格", () => {
    const table = tableOf(
      [
        { id: "k1", text: "锂电池能量密度最高，约 150–250 Wh/kg。" },
        { id: "k2", text: "铅酸电池能量密度最低。" },
        { id: "k3", text: "锂电池度电成本高。" },
        { id: "k4", text: "铅酸电池度电成本低。" },
      ],
      ["能量密度", "度电成本"]
    );
    const li = table.columns.find((column) => column.label === "锂电池")!;
    expect(li.values.find((value) => value.dimension === "能量密度")?.text).toBe("最高");
  });

  it("重复维度名前缀被剥掉", () => {
    const table = tableOf(
      [
        { id: "k1", text: "锂电池度电成本高。" },
        { id: "k2", text: "铅酸电池初始购置成本最低。" },
        { id: "k3", text: "锂电池能量密度最高。" },
        { id: "k4", text: "铅酸电池能量密度最低。" },
      ],
      ["能量密度", "度电成本"]
    );
    const lead = table.columns.find((column) => column.label === "铅酸电池")!;
    expect(lead.values.find((value) => value.dimension === "度电成本")?.text).toBe("最低");
  });

  it("停用词片段不当作别名", () => {
    const table = tableOf(
      [
        { id: "k1", text: "锂电池使用有机电解液，存在热失控风险。" },
        { id: "k2", text: "铅酸电池安全性较高。" },
        { id: "k3", text: "锂电池能量密度最高。" },
        { id: "k4", text: "铅酸电池能量密度最低。" },
      ],
      ["能量密度", "安全性"]
    );
    const li = table.columns.find((column) => column.label === "锂电池")!;
    expect(li.values.find((value) => value.dimension === "安全性")?.text).toBe("风险");
  });

  it("复合维度不吸收原料成本", () => {
    const table = tableOf(
      [
        { id: "k1", text: "锂电池原料成本高。" },
        { id: "k2", text: "铅酸电池原料便宜、工艺成熟。" },
        { id: "k3", text: "锂电池能量密度最高。" },
        { id: "k4", text: "铅酸电池能量密度最低。" },
      ],
      ["能量密度", "资源丰度与供应链"]
    );
    const lead = table.columns.find((column) => column.label === "铅酸电池")!;
    expect(lead.values.find((value) => value.dimension === "资源丰度与供应链")?.text).not.toContain("便宜");
  });
});

describe("对比矩阵维度去重", () => {
  it("复合维度吞掉同名子维度", () => {
    const entities = [
      { id: "a", kind: "concept" as const, label: "甲公司" },
      { id: "b", kind: "concept" as const, label: "乙公司" },
      { id: "cost", kind: "concept" as const, label: "成本" },
      { id: "resource", kind: "concept" as const, label: "资源丰度" },
      { id: "chain", kind: "concept" as const, label: "资源丰度与供应链" },
    ];
    const knowledge = {
      claims: [
        { id: "k1", text: "甲公司成本低。" },
        { id: "k2", text: "乙公司成本高。" },
        { id: "k3", text: "甲公司资源丰度高。" },
        { id: "k4", text: "乙公司资源丰度低。" },
        { id: "k5", text: "甲公司资源丰度与供应链完整。" },
        { id: "k6", text: "乙公司资源丰度与供应链不完整。" },
      ],
    } as unknown as KnowledgePack;
    const steps: Step[] = [{ id: "s1", kind: "reason", description: "比较维度：成本、资源丰度与供应链。" }];
    const table = comparisonTable(knowledge, entities, [], steps)!;
    expect(table.dimensions).toEqual(["成本", "资源丰度与供应链"]);
  });
});

describe("对比矩阵别名优先级", () => {
  it("显式维度名优先于定义别名", () => {
    const entities = [
      { id: "na", kind: "concept" as const, label: "钠离子电池" },
      { id: "lead", kind: "concept" as const, label: "铅酸电池" },
      { id: "cycle", kind: "concept" as const, label: "循环寿命", description: "容量衰减到阈值前的循环次数。" },
      { id: "low", kind: "concept" as const, label: "低温性能", description: "低温环境下的容量保持率。" },
    ];
    const knowledge = {
      claims: [
        { id: "k1", text: "钠离子电池低温性能优于磷酸铁锂，铅酸电池低温容量衰减最明显。" },
        { id: "k2", text: "钠离子电池循环寿命长。" },
        { id: "k3", text: "铅酸电池循环寿命短。" },
        { id: "k4", text: "铅酸电池成本低。" },
      ],
    } as unknown as KnowledgePack;
    const steps: Step[] = [
      { id: "s1", kind: "reason", description: "低温性能：低温下的容量保持率。" },
      { id: "s2", kind: "reason", description: "循环寿命：容量衰减前的循环次数。" },
    ];
    const table = comparisonTable(knowledge, entities, [], steps)!;
    const na = table.columns.find((column) => column.label === "钠离子电池")!;
    const lead = table.columns.find((column) => column.label === "铅酸电池")!;
    expect(na.values.find((value) => value.dimension === "低温性能")?.text).toBe("优于磷酸铁锂");
    expect(lead.values.find((value) => value.dimension === "低温性能")?.text).toBe("容量衰减最明显");
    expect(na.values.find((value) => value.dimension === "循环寿命")).toBeDefined();
  });
});
