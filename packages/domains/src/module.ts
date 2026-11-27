import type {
  CapabilitySnapshot,
  CompileSettings,
  ComponentSnapshot,
  DomainPack,
  FigurePlanExample,
  FigurePlanTask,
  FigurePortResolver,
  SceneRepresentation,
  VisualCatalog,
} from "@aniany/contracts";

/** 一个领域的完整装配配置（components / capabilities / compile / domain / figure）。 */
export interface DomainProfile {
  id: string;
  /** 给播放器/日志展示的短标签（不要在上层硬编码 id → 文案）。 */
  label: string;
  description: string;
  /** 模型路由失败时的确定性兜底关键词。 */
  keywords: string[];
  /**
   * 确定性预判：这题是否属于本领域（求解器/关键词），命中则跳过 LLM 路由。
   * 装配层按注册顺序取第一个 claim 的 profile；general 不声明，作最终兜底/交给 LLM。
   */
  claims?(question: string): boolean;
  /**
   * 求解器（带 semantic 的领域包）：内容模型按顺序尝试，解得出就用确定性步骤；推导阶段同一份，解得出就不调用模型。
   * 求解器附带的拆拍规则（transformOnly）在装配时并入导演策略。有求解器解得出的题由本领域直接认领（不走大模型路由）。
   */
  solvers?: readonly DomainPack[];
  components: ComponentSnapshot;
  capabilitySnapshot: CapabilitySnapshot;
  /** 画面能力目录（composition 用；director 的快照由它投影）。 */
  visualCatalog: VisualCatalog;
  compileSettings: CompileSettings;
  domainPack: DomainPack;
  /** 有值 = 本领域生成示意图计划（注入图模型）。 */
  figure?: {
    domain: string;
    examples?: FigurePlanExample[];
    portResolver?: FigurePortResolver;
    /** 领域给图规划模型的额外说明。 */
    instructions?: string;
    /** 多学科族同课：多个图领域任务；提供时忽略上面的单领域配置。 */
    tasks?: FigurePlanTask[];
  };
  /** 是否生成情景面板（讲到某步骤时弹出情景浮层）；缺省不生成。 */
  scenario?: boolean;
  /** 解答题是否生成逐行推导（推导板书）；缺省不生成。有求解器的领域不需要。 */
  derivation?: boolean;
  /** 有推导 / 计算的课是否用解题流程图取代推导板书；缺省不用。 */
  flow?: boolean;
  /**
   * 可延后的增强阶段（先播后补）：先出不含它们的课交给播放器，再补上后换成完整版本。
   * 只能放「下游把它当可选依赖、且不改变课程结构」的阶段（如情景浮层）；推导会改变步骤结构，不能延后。
   */
  deferred?: readonly string[];
  /** 领域自己的产物校验；返回错误文案（undefined = 通过）。 */
  validate?(representation: SceneRepresentation): string | undefined;
}
