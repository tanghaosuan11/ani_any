import type { ComponentSnapshot, Diagnostic, SceneDocument } from "@aniany/contracts";

/**
 * 文档级设计规则：只有在没被展开成内核树之前才看得到语义（如标注意义）。
 * R10 强调手法白名单；correct / error 的勾叉是判分语义，不参与强调规则。
 */

const EMPHASIS_MEANINGS = new Set(["key", "trap", "answer"]);
const EMPHASIS_SHAPES = new Set(["marker", "underline", "circle", "box"]);

export function designRuleDiagnostics(document: SceneDocument, components: ComponentSnapshot): Diagnostic[] {
  const issues: Diagnostic[] = [];
  const recipes = new Map(components.components.map((recipe) => [recipe.type, recipe]));
  for (const scene of document.scenes) {
    for (const node of scene.nodes) {
      if (recipes.get(node.componentType)?.semanticCategory !== "annotation") continue;
      const meaning = node.props.meaning;
      if (typeof meaning !== "string" || !EMPHASIS_MEANINGS.has(meaning)) continue;
      const shape = node.props.shape;
      if (typeof shape === "string" && EMPHASIS_SHAPES.has(shape)) continue;
      issues.push({
        code: "DESIGN_R10",
        severity: "warning",
        message: `标注 ${node.id} 的强调手法 ${typeof shape === "string" ? shape : "(缺省)"} 不在白名单`,
        targetRef: node.id,
      });
    }
  }
  return issues;
}
