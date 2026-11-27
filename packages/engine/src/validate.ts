import type { Diagnostic, SceneDocument, ComponentSnapshot } from "@aniany/contracts";

/**
 * 确定性编译的内部模块：validate（L4/L5）。
 *
 * 返回 ValidationReport；error 级别视为阻断（ok=false）。
 */

export interface ValidationReport {
  issues: Diagnostic[];
  ok: boolean;
}

export function validateDocument(document: SceneDocument, components: ComponentSnapshot): ValidationReport {
  const issues: Diagnostic[] = [];
  const byType = new Map(components.components.map((c) => [c.type, c]));
  const knownTypes = new Set(byType.keys());

  const sceneIds = new Set<string>();
  for (const scene of document.scenes) {
    if (sceneIds.has(scene.id)) {
      issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `场景 id 重复：${scene.id}` });
    }
    sceneIds.add(scene.id);

    const nodeIds = new Set<string>();
    for (const node of scene.nodes) {
      if (!knownTypes.has(node.componentType)) {
        issues.push({
          code: "COMPILE_VALIDATION",
          severity: "error",
          message: `未知组件类型 ${node.componentType}（场景 ${scene.id} 节点 ${node.id}）`,
          targetRef: node.id,
        });
      }
      if (nodeIds.has(node.id)) {
        issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `节点 id 重复：${node.id}` });
      }
      nodeIds.add(node.id);

      // 组件级 props 合同校验（recipe.propsSchema；失败视为阻断）。
      const recipe = byType.get(node.componentType);
      if (recipe) {
        try {
          recipe.propsSchema.parse(node.props);
        } catch (err) {
          issues.push({
            code: "COMPILE_VALIDATION",
            severity: "error",
            message: `节点 ${node.id} 的 props 不合法：${err instanceof Error ? err.message : String(err)}`,
            targetRef: node.id,
          });
        }
        if (recipe.validate) {
          try {
            issues.push(...recipe.validate(node.props));
          } catch (err) {
            issues.push({
              code: "COMPILE_VALIDATION",
              severity: "error",
              message: `节点 ${node.id} 的组件校验崩溃：${err instanceof Error ? err.message : String(err)}`,
              targetRef: node.id,
            });
          }
        }
      }
    }

    // 场景级编组：id 唯一、成员存在、一个节点不重复入组。
    const groupIds = new Set<string>();
    const grouped = new Map<string, string>();
    for (const group of scene.groups ?? []) {
      if (groupIds.has(group.id)) {
        issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `编组 id 重复：${group.id}`, targetRef: group.id });
      }
      groupIds.add(group.id);
      if (group.nodeIds.length === 0) {
        issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `编组 ${group.id} 没有成员`, targetRef: group.id });
      }
      for (const nodeId of group.nodeIds) {
        if (!nodeIds.has(nodeId)) {
          issues.push({
            code: "COMPILE_VALIDATION",
            severity: "error",
            message: `编组 ${group.id} 引用了不存在的节点 ${nodeId}`,
            targetRef: nodeId,
          });
        }
        const prev = grouped.get(nodeId);
        if (prev !== undefined) {
          issues.push({
            code: "COMPILE_VALIDATION",
            severity: "error",
            message: `节点 ${nodeId} 重复入组（${prev} / ${group.id}）`,
            targetRef: nodeId,
          });
        } else {
          grouped.set(nodeId, group.id);
        }
      }
    }

    // Beat 引用：emphasis 指向同幕节点；partChanges 指向同幕节点，组件声明了子部件时还须是声明过的子部件。
    // 不阻断（对应的时间轴条目在运行时找不到目标，不影响其它内容），但必须暴露出来。
    const nodeById = new Map(scene.nodes.map((node) => [node.id, node]));
    const declaredParts = new Map<string, ReadonlySet<string> | undefined>();
    const partsOf = (nodeId: string): ReadonlySet<string> | undefined => {
      if (!declaredParts.has(nodeId)) {
        const node = nodeById.get(nodeId);
        const recipe = node ? byType.get(node.componentType) : undefined;
        declaredParts.set(nodeId, node && recipe?.parts ? new Set(recipe.parts(node.props).map((p) => p.name)) : undefined);
      }
      return declaredParts.get(nodeId);
    };
    // 组件的部件依赖必须指向本组件声明过的部件（组件自身声明不一致时尽早暴露）。
    for (const node of scene.nodes) {
      const recipe = byType.get(node.componentType);
      const specs = recipe?.parts?.(node.props) ?? [];
      const names = new Set(specs.map((spec) => spec.name));
      for (const spec of specs) {
        for (const dep of spec.dependsOn ?? []) {
          if (!names.has(dep)) {
            issues.push({ code: "COMPILE_PART_DEPENDS", severity: "warning", message: `节点 ${node.id} 的部件 ${spec.name} 依赖未声明的部件 ${dep}`, targetRef: `${node.id}#${spec.name}` });
          }
        }
      }
    }

    for (const beat of scene.beats) {
      for (const id of beat.emphasis ?? []) {
        if (!nodeIds.has(id)) {
          issues.push({ code: "COMPILE_BEAT_REF", severity: "warning", message: `beat ${beat.id} 的 emphasis 指向不存在的节点 ${id}`, targetRef: id });
        }
      }
      const badPart = (ref: string) => {
        const [nodeId, part] = ref.split("#", 2) as [string, string | undefined];
        const parts = nodeIds.has(nodeId) && part ? partsOf(nodeId) : undefined;
        return !part || !nodeIds.has(nodeId) || (parts !== undefined && !parts.has(part));
      };
      for (const change of beat.partChanges ?? []) {
        if (badPart(change.part)) {
          issues.push({ code: "COMPILE_BEAT_REF", severity: "warning", message: `beat ${beat.id} 的子部件变化指向不存在的目标 ${change.part}`, targetRef: change.part });
        }
      }
      for (const ref of beat.spotlight ?? []) {
        if (badPart(ref)) {
          issues.push({ code: "COMPILE_BEAT_REF", severity: "warning", message: `beat ${beat.id} 的聚光灯指向不存在的子部件 ${ref}`, targetRef: ref });
        }
      }
    }

    // 场景级补间轨道：目标存在、关键帧时间单调、值类型与属性匹配。
    for (const anim of scene.animations ?? []) {
      const animLabel = anim.target.kind === "group" ? `group:${anim.target.id}` : anim.target.id;
      // 允许指向组件内部子部件（`node#part`），前缀必须是已声明节点。
      const baseNodeId = anim.target.id.split("#")[0]!;
      const targetExists = anim.target.kind === "group" ? groupIds.has(anim.target.id) : nodeIds.has(baseNodeId);
      if (!targetExists) {
        issues.push({
          code: "COMPILE_VALIDATION",
          severity: "error",
          message: `动画目标不存在：${animLabel}（场景 ${scene.id}）`,
          targetRef: animLabel,
        });
      }
      if (anim.keyframes.length === 0) {
        issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画 ${animLabel} 没有关键帧`, targetRef: animLabel });
      }
      let lastAt = Number.NEGATIVE_INFINITY;
      for (const k of anim.keyframes) {
        if (!Number.isFinite(k.at) || k.at < lastAt) {
          issues.push({
            code: "COMPILE_VALIDATION",
            severity: "error",
            message: `动画 ${animLabel} 的关键帧时间必须有限且单调递增`,
            targetRef: animLabel,
          });
        }
        lastAt = k.at;
        const isVec = typeof k.value === "object";
        if ((anim.property === "translate") !== isVec) {
          issues.push({
            code: "COMPILE_VALIDATION",
            severity: "error",
            message: `动画 ${animLabel} 的 ${anim.property} 值类型不匹配（translate 用 {x,y}，其余用 number）`,
            targetRef: animLabel,
          });
        }
        if (typeof k.value === "object") {
          if (!Number.isFinite(k.value.x) || !Number.isFinite(k.value.y)) {
            issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画 ${animLabel} 的值不是有限数`, targetRef: animLabel });
          }
        } else if (!Number.isFinite(k.value)) {
          issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画 ${animLabel} 的值不是有限数`, targetRef: animLabel });
        }
      }
      if (anim.pivot && (!Number.isFinite(anim.pivot.x) || !Number.isFinite(anim.pivot.y))) {
        issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画 ${animLabel} 的 pivot 不是有限数`, targetRef: animLabel });
      }
    }

    // 场景级声明式动作（AnimationPlan）。
    for (const action of scene.animation?.actions ?? []) {
      const target = action.target;
      const label = target.kind === "group" ? `group:${target.id}` : target.id;
      const baseNodeId = target.id.split("#")[0]!;
      const exists = target.kind === "group" ? groupIds.has(target.id) : nodeIds.has(baseNodeId);
      if (!exists) {
        issues.push({
          code: "COMPILE_VALIDATION",
          severity: "error",
          message: `动画动作目标不存在：${label}（场景 ${scene.id}）`,
          targetRef: label,
        });
      }
      if ("at" in action && !Number.isFinite(action.at)) {
        issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画动作 ${label} 的 at 不是有限数`, targetRef: label });
      }
      if (action.kind === "show" && action.duration !== undefined && (!Number.isFinite(action.duration) || action.duration < 0)) {
        issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画动作 ${label} 的 duration 非法`, targetRef: label });
      }
      if ((action.kind === "highlight" || action.kind === "move") && (!Number.isFinite(action.duration) || action.duration < 0)) {
        issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画动作 ${label} 的 duration 非法`, targetRef: label });
      }
      if (action.kind === "move") {
        if (!Number.isFinite(action.to.x) || !Number.isFinite(action.to.y)) {
          issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画动作 ${label} 的 to 不是有限数`, targetRef: label });
        }
        if (action.from && (!Number.isFinite(action.from.x) || !Number.isFinite(action.from.y))) {
          issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画动作 ${label} 的 from 不是有限数`, targetRef: label });
        }
      }
      if (action.kind === "tween") {
        let lastAt = Number.NEGATIVE_INFINITY;
        for (const k of action.keyframes) {
          if (!Number.isFinite(k.at) || k.at < lastAt) {
            issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画动作 ${label} 的关键帧时间必须有限且单调递增`, targetRef: label });
          }
          lastAt = k.at;
          const isVec = typeof k.value === "object";
          if ((action.property === "translate") !== isVec) {
            issues.push({ code: "COMPILE_VALIDATION", severity: "error", message: `动画动作 ${label} 的 ${action.property} 值类型不匹配`, targetRef: label });
          }
        }
      }
    }
  }

  const ok = !issues.some((i) => i.severity === "error");
  return { issues, ok };
}
