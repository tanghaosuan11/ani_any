/** 幕内可见性：只读 layout 的中立信号（accumulate / pinned / transient / pageStarts），不解析模板或布局意图。 */

export interface SceneDisplay {
  /** true = 累积显示；false = 原地替换（新节点出现时隐藏上一个）。 */
  accumulate: boolean;
  /** 整幕常驻的节点 id（不被替换、不作为「上一个节点」）。 */
  pinned?: readonly string[];
  /** 累积显示时，新节点出现后让上一个节点变淡。 */
  dimHistory?: boolean;
  /** 分页：这些节点开启新的一页，出现时上一页已显示的内容翻走（淡出）。 */
  pageStarts?: readonly string[];
  /** 临时节点：只在所属分镜期间显示，分镜结束时淡出（如浮层、讲解卡）。 */
  transient?: readonly string[];
  /** 描边出现：节点 → 描边总长（出现时用 dashOffset 从总长补间到 0，像笔画出来）。与可见性无关。 */
  drawOn?: Readonly<Record<string, number>>;
  /** 浮层（也是临时节点）：在本分镜新描边画完后出现（视线先落到原文、再到浮层）。 */
  overlays?: readonly string[];
  /** 不压暗底层的浮层（角落辅助面板）；缺省所有浮层都压暗。 */
  nonModalOverlays?: readonly string[];
}

/** 退场动作：hide = 淡出（reason 决定时长）；dim = 变淡但保留。 */
export type ExitAction = { kind: "hide"; nodeId: string; reason: "page" | "replace" } | { kind: "dim"; nodeId: string };

export interface EnterPlan {
  /** 需要随新节点出现而执行的退场动作（按输出顺序）。 */
  exits: ExitAction[];
  /** 是否翻页（翻页那一行不做跨页 morph）。 */
  turnsPage: boolean;
  pinned: boolean;
  /** 是否临时节点（所属分镜结束时淡出）。 */
  transient: boolean;
}

export class SceneVisibility {
  private readonly accumulate: boolean;
  private readonly pinned: ReadonlySet<string>;
  private readonly dimHistory: boolean;
  private readonly pageStarts: ReadonlySet<string>;
  private readonly transient: ReadonlySet<string>;
  /** 当前页已显示的内容节点（翻页时一起淡出）。 */
  private pageNodes: string[] = [];
  private lastNodeId: string | undefined;

  constructor(display?: SceneDisplay) {
    this.accumulate = display?.accumulate ?? false;
    this.pinned = new Set(display?.pinned ?? []);
    this.dimHistory = this.accumulate && display?.dimHistory === true;
    this.pageStarts = new Set(display?.pageStarts ?? []);
    this.transient = new Set(display?.transient ?? []);
  }

  /** 节点首次出现：返回需要随之执行的退场动作，并更新状态。 */
  enter(nodeId: string): EnterPlan {
    if (this.pinned.has(nodeId)) return { exits: [], turnsPage: false, pinned: true, transient: false };
    if (this.transient.has(nodeId)) return { exits: [], turnsPage: false, pinned: false, transient: true };

    const exits: ExitAction[] = [];
    const turnsPage = this.pageStarts.has(nodeId) && this.pageNodes.length > 0;
    if (turnsPage) {
      for (const id of this.pageNodes) exits.push({ kind: "hide", nodeId: id, reason: "page" });
      this.pageNodes = [];
    }
    if (this.lastNodeId && !turnsPage) {
      if (!this.accumulate) exits.push({ kind: "hide", nodeId: this.lastNodeId, reason: "replace" });
      if (this.dimHistory) exits.push({ kind: "dim", nodeId: this.lastNodeId });
    }

    this.lastNodeId = nodeId;
    // 原地替换时上一个节点已被隐藏，当前页只剩新节点；累积时追加。
    this.pageNodes = this.accumulate ? [...this.pageNodes, nodeId] : [nodeId];
    return { exits, turnsPage, pinned: false, transient: false };
  }
}
