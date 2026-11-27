import { scenarioRecipe, type ScenarioProps } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

const props: ScenarioProps = {
  columns: [
    { id: "c0", title: "当事人", entities: ["gao"] },
    { id: "c1", title: "一审", entities: ["court", "judgment"] },
    { id: "c2", title: "二审", entities: ["city"] },
  ],
  entities: [
    { id: "gao", kind: "person", label: "高某" },
    { id: "court", kind: "institution", label: "县法院" },
    { id: "judgment", kind: "document", label: "一审判决" },
    { id: "city", kind: "group", label: "合议庭", members: ["neutral", "primary"] },
  ],
  tags: [{ id: "term", entity: "judgment", text: "4 年", tone: "warn" }],
  relations: [
    { id: "appeal", from: "gao", to: "court", label: "上诉" },
    { id: "raise", from: "city", to: "gao", label: "上诉不加刑", blocked: true },
    { id: "issue", from: "court", to: "judgment" },
  ],
  marks: [{ id: "x", entity: "judgment", kind: "cross" }],
};

export default recipeCase("scenario-panel", scenarioRecipe(), props, { narration: "情景面板基线" });
