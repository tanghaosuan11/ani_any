import { describe, expect, it } from "vitest";
import { AlgebraLessonSchema, algebraDomainPack, solveLinearEquation } from "../src/index";

describe("代数 DomainPack", () => {
  it("求解 ax + b = c", () => {
    const solution = solveLinearEquation("解方程 2x + 3 = 7");
    const lesson = AlgebraLessonSchema.parse(solution.payload);
    expect(lesson.roots).toEqual([2]);
    expect(lesson.solved).toBe(true);
    expect(solution.steps).toHaveLength(4);
  });

  it("步骤带结构化 latex 公式", () => {
    const solution = solveLinearEquation("解方程 2x + 3 = 7");
    expect(solution.steps?.map((s) => s.formula)).toEqual(["2x + 3 = 7", "2x = 7 - 3", "2x = 4", "x = 2"]);
  });

  it("步骤带 term 级变换元数据", () => {
    const solution = solveLinearEquation("解方程 2x + 3 = 7");
    const moves = solution.steps?.[1]?.transform?.mapping;
    expect(moves).toEqual([
      { from: "2x", to: "2x", kind: "same" },
      { from: "+3", to: "-3", kind: "sign-flip" },
      { from: "7", to: "7", kind: "same" },
    ]);
    // 化简：7 - 3 合并成 4
    expect(solution.steps?.[2]?.transform?.mapping).toContainEqual({ from: "7", to: "4", kind: "combine" });
    // 求解：2x → x（除以 2）
    expect(solution.steps?.[3]?.transform?.mapping).toContainEqual({ from: "2x", to: "x", kind: "divide" });
  });

  it("求解 ax - b = c", () => {
    const solution = solveLinearEquation("3x - 5 = 10");
    const lesson = AlgebraLessonSchema.parse(solution.payload);
    expect(lesson.roots).toEqual([5]);
  });

  it("无法识别时 solved=false", () => {
    const solution = solveLinearEquation("什么是光合作用");
    const lesson = AlgebraLessonSchema.parse(solution.payload);
    expect(lesson.solved).toBe(false);
  });

  it("DomainPack 结构完整", () => {
    expect(algebraDomainPack.id).toBe("algebra");
    expect(algebraDomainPack.semantic).toBeDefined();
    expect(algebraDomainPack.semantic!.solve("2x = 4").payload).toEqual({ roots: [2], solved: true });
  });
});
