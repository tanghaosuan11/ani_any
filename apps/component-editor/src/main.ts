import { WebRenderer } from "@aniany/renderer-web";
import { PlaybackEngine } from "@aniany/runtime";
import type { ComponentEditorSpec, EditorField, PlotCurve } from "@aniany/contracts";
import type { SceneDocument } from "@aniany/contracts";
import { documentNode, documentNodes, patchNodeProps } from "./document";
import { curveExpression, parsePlotFunction } from "./plot-function";
import { saveJson } from "./file-access";
import { commit, createHistory, dirty, redo, replace, undo, type EditHistory } from "./history";
import { chooseProfile, documentComponentTypes } from "./profiles";
import { parseInitialQuery } from "./query";
import type { EditorCatalogEntry, EditorProfile } from "../../../scripts/lib/editor-catalog";
import { DEFAULT_PROFILE_ID } from "../../../scripts/lib/editor-profile";

interface CatalogResponse {
  profiles: EditorProfile[];
  messages: Record<string, string>;
}

interface ValidateResponse {
  ok: boolean;
  error?: string;
}

interface PreviewResponse {
  ok: boolean;
  playable?: string;
  issues?: unknown[];
  error?: string;
}

const VIEWPORT = { width: 1280, height: 720 };

const state = {
  profiles: [] as EditorProfile[],
  messages: {} as Record<string, string>,
  selectedProfile: "",
  selected: "",
  history: createHistory<Record<string, unknown>>({}),
  baseline: "{}",
  document: undefined as SceneDocument | undefined,
  documentName: "",
  nodeId: "",
  result: "" as string,
  playable: undefined as string | undefined,
  previewIssues: [] as unknown[],
  previewError: "" as string,
  previewPlaying: false,
};

const root = document.getElementById("app") as HTMLDivElement;
let engine: PlaybackEngine | undefined;
let renderer: WebRenderer | undefined;
let previewStage: HTMLDivElement | undefined;
let previewFrame: HTMLDivElement | undefined;
let raf: number | undefined;
let lastFrame = 0;

function getAt(value: unknown, pointer: string): unknown {
  if (pointer === "") return value;
  return pointer
    .split("/")
    .slice(1)
    .reduce<unknown>((current, key) => {
      if (current === null || typeof current !== "object") return undefined;
      return (current as Record<string, unknown>)[key];
    }, value);
}

function setAt(value: Record<string, unknown>, pointer: string, next: unknown): void {
  const keys = pointer.split("/").slice(1);
  if (keys.length === 0) return;
  let current: Record<string, unknown> = value;
  for (let index = 0; index < keys.length - 1; index++) {
    const key = keys[index]!;
    const child = current[key];
    if (child === null || typeof child !== "object") {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }
  current[keys[keys.length - 1]!] = next;
}

function edit(mutate: (draft: Record<string, unknown>) => void): void {
  const draft = structuredClone(state.history.present);
  mutate(draft);
  state.history = commit(state.history, draft);
  syncDocument(draft);
  remember();
  const pre = root.querySelector(".props");
  if (pre) pre.textContent = JSON.stringify(draft, null, 2);
  const marker = root.querySelector(".dirty");
  if (marker) marker.textContent = dirty(draft, state.baseline) ? "● 未保存" : "";
  syncHistoryButtons();
}

function syncDocument(next: Record<string, unknown>): void {
  if (!state.document || !state.nodeId) return;
  try {
    state.document = patchNodeProps(state.document, state.nodeId, next);
  } catch {
    // 节点被移出文档：停止写回，避免保存到错误位置。
    state.nodeId = "";
  }
}

function syncHistoryButtons(): void {
  const undoButton = document.getElementById("undo");
  if (undoButton instanceof HTMLButtonElement) undoButton.disabled = state.history.past.length === 0;
  const redoButton = document.getElementById("redo");
  if (redoButton instanceof HTMLButtonElement) redoButton.disabled = state.history.future.length === 0;
}

function props(): Record<string, unknown> {
  return state.history.present;
}

interface StoredEditorState {
  profile: string;
  type: string;
  props: Record<string, unknown>;
}

const STATE_KEY = "aniany.component-editor.state";

function remember(): void {
  if (!state.selected || !state.selectedProfile) return;
  try {
    sessionStorage.setItem(STATE_KEY, JSON.stringify({ profile: state.selectedProfile, type: state.selected, props: state.history.present }));
  } catch {
    // 隐私模式或配额不足时放弃恢复，不影响编辑。
  }
}

function remembered(): StoredEditorState | undefined {
  try {
    const raw = sessionStorage.getItem(STATE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<StoredEditorState>;
    if (typeof parsed.profile !== "string" || typeof parsed.type !== "string") return undefined;
    if (!parsed.props || typeof parsed.props !== "object" || Array.isArray(parsed.props)) return undefined;
    return { profile: parsed.profile, type: parsed.type, props: parsed.props };
  } catch {
    return undefined;
  }
}

function activeProfile(): EditorProfile | undefined {
  return state.profiles.find((profile) => profile.id === state.selectedProfile);
}

function activeEntry(): EditorCatalogEntry | undefined {
  return activeProfile()?.components.find((entry) => entry.type === state.selected);
}

function profileForDocument(document: SceneDocument): EditorProfile | undefined {
  return chooseProfile(state.profiles, documentComponentTypes(document), state.selectedProfile);
}

function profileContaining(type: string): EditorProfile | undefined {
  const current = activeProfile();
  if (current?.components.some((entry) => entry.type === type)) return current;
  return state.profiles.find((profile) => profile.components.some((entry) => entry.type === type));
}

function clearPreview(): void {
  state.playable = undefined;
  state.previewIssues = [];
  state.previewError = "";
  stopPreview();
}

function selectProfile(profileId: string): void {
  const profile = state.profiles.find((item) => item.id === profileId);
  if (!profile) return;
  state.selectedProfile = profile.id;
  const nodeRef = state.document && state.nodeId ? documentNode(state.document, state.nodeId) : undefined;
  const nodeEntry = nodeRef ? profile.components.find((entry) => entry.type === nodeRef.componentType) : undefined;
  const sameType = profile.components.find((entry) => entry.type === state.selected);
  if (nodeRef && nodeEntry) {
    state.selected = nodeEntry.type;
    state.history = replace(structuredClone(nodeRef.props));
  } else {
    state.nodeId = "";
    const entry = sameType ?? profile.components[0];
    state.selected = entry?.type ?? "";
    state.history = replace(structuredClone(entry?.editor.defaults ?? {}));
  }
  state.baseline = JSON.stringify(state.history.present);
  state.result = "";
  clearPreview();
  remember();
  render();
  if (state.document) void runDocumentPreview();
  else void runPreview();
}

function visible(field: EditorField, props: Record<string, unknown>): boolean {
  if (!field.visibleWhen) return true;
  const value = getAt(props, field.visibleWhen.path);
  const condition = field.visibleWhen;
  if (condition.equals !== undefined) return value === condition.equals;
  if (condition.oneOf) return condition.oneOf.includes(value);
  if (condition.truthy !== undefined) return Boolean(value) === condition.truthy;
  return true;
}

function tokenRef(field: EditorField): string {
  if (field.optionsRef) return field.optionsRef;
  return field.tokenKind === "style" ? "design.style" : "design.color";
}

function fieldInput(field: EditorField, entry: EditorCatalogEntry): HTMLElement {
  const wrapper = document.createElement("label");
  wrapper.className = "field";
  const title = document.createElement("span");
  title.className = "label";
  title.textContent = state.messages[field.labelKey] ?? field.labelKey;
  if (field.required) title.textContent += " *";
  if (field.advanced) title.textContent += " 高级";
  wrapper.appendChild(title);

  const current = getAt(props(), field.path);
  if (field.control === "readonly") {
    const readonly = document.createElement("code");
    readonly.textContent = String(current ?? "-");
    wrapper.appendChild(readonly);
    return wrapper;
  }

  if (field.control === "toggle") {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = current === true;
    input.addEventListener("change", () => edit((draft) => setAt(draft, field.path, input.checked)));
    wrapper.appendChild(input);
    return wrapper;
  }

  if (field.control === "select" || field.control === "token") {
    const select = document.createElement("select");
    const options = field.control === "token" ? entry.options[tokenRef(field)] ?? [] : field.options ?? entry.options[field.optionsRef ?? ""] ?? [];
    const blank = document.createElement("option");
    blank.value = "";
    blank.textContent = "（不设置）";
    select.appendChild(blank);
    for (const option of options) {
      const item = document.createElement("option");
      item.value = option.value;
      item.textContent = option.label ?? (option.labelKey ? state.messages[option.labelKey] ?? option.labelKey : option.value);
      select.appendChild(item);
    }
    select.value = typeof current === "string" ? current : "";
    select.addEventListener("change", () => edit((draft) => setAt(draft, field.path, select.value || undefined)));
    wrapper.appendChild(select);
    return wrapper;
  }

  if (field.control === "plot-function") {
    const curves = getAt(props(), field.path) as PlotCurve[] | undefined;
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "例如 x^2、sin(x)、1/x";
    input.value = curveExpression(curves) ?? "";
    input.addEventListener("change", () => {
      const xMin = getAt(props(), "/xMin");
      const xMax = getAt(props(), "/xMax");
      const yMin = getAt(props(), "/yMin");
      const yMax = getAt(props(), "/yMax");
      const parsed = parsePlotFunction(input.value, {
        ...(typeof xMin === "number" ? { xMin } : {}),
        ...(typeof xMax === "number" ? { xMax } : {}),
        ...(typeof yMin === "number" ? { yMin } : {}),
        ...(typeof yMax === "number" ? { yMax } : {}),
      });
      if (!parsed.ok) {
        input.classList.add("bad");
        input.title = parsed.error;
        return;
      }
      const label = getAt(props(), "/label");
      const updateLabel = typeof label !== "string" || label.trim() === "" || /^y\s*=/i.test(label);
      edit((draft) => {
        setAt(draft, field.path, parsed.result.curves);
        setAt(draft, "/aspect", parsed.result.aspect ?? "auto");
        setAt(draft, "/aspectAxis", parsed.result.aspectAxis ?? "x");
        if (updateLabel) setAt(draft, "/label", parsed.result.title);
      });
      input.classList.remove("bad");
      input.title = "";
      render();
    });
    wrapper.appendChild(input);
    return wrapper;
  }

  if (field.control === "list" || field.control === "object") {
    const textarea = document.createElement("textarea");
    textarea.rows = 4;
    textarea.value = JSON.stringify(current ?? (field.control === "list" ? [] : {}), null, 2);
    textarea.addEventListener("change", () => {
      try {
        const parsed: unknown = JSON.parse(textarea.value);
        edit((draft) => setAt(draft, field.path, parsed));
        textarea.classList.remove("bad");
      } catch {
        textarea.classList.add("bad");
      }
    });
    wrapper.appendChild(textarea);
    return wrapper;
  }

  if (field.control === "number" || field.control === "range") {
    const input = document.createElement("input");
    input.type = "number";
    if (field.min !== undefined) input.min = String(field.min);
    if (field.max !== undefined) input.max = String(field.max);
    if (field.step !== undefined) input.step = String(field.step);
    input.value = typeof current === "number" ? String(current) : "";
    input.addEventListener("change", () => edit((draft) => setAt(draft, field.path, input.value === "" ? undefined : Number(input.value))));
    wrapper.appendChild(input);
    return wrapper;
  }

  const input = field.control === "multiline" ? document.createElement("textarea") : document.createElement("input");
  if (input instanceof HTMLInputElement) input.type = "text";
  else input.rows = 3;
  input.value = typeof current === "string" ? current : "";
  input.addEventListener("change", () => edit((draft) => setAt(draft, field.path, input.value)));
  wrapper.appendChild(input);
  return wrapper;
}

function render(): void {
  const entry = activeEntry();
  root.replaceChildren();
  const layout = document.createElement("div");
  layout.className = "layout";

  const sidebar = document.createElement("aside");
  sidebar.innerHTML = `<h1>组件编辑器</h1><p class="hint">只改 props，不写回文档。</p>`;
  const profileSelect = document.createElement("select");
  profileSelect.className = "profile-select";
  for (const profile of state.profiles) {
    const option = document.createElement("option");
    option.value = profile.id;
    option.textContent = `${profile.label}（${profile.id}）`;
    option.selected = profile.id === state.selectedProfile;
    profileSelect.appendChild(option);
  }
  profileSelect.addEventListener("change", () => selectProfile(profileSelect.value));
  sidebar.appendChild(profileSelect);
  for (const item of activeProfile()?.components ?? []) {
    const button = document.createElement("button");
    button.textContent = `${item.type} v${item.version}`;
    button.className = item.type === state.selected ? "active" : "";
    button.addEventListener("click", () => {
      state.selected = item.type;
      state.history = replace(structuredClone(item.editor.defaults ?? {}));
      state.baseline = JSON.stringify(state.history.present);
      state.document = undefined;
      state.documentName = "";
      state.nodeId = "";
      state.result = "";
      clearPreview();
      remember();
      render();
      void runPreview();
    });
    sidebar.appendChild(button);
  }
  layout.appendChild(sidebar);

  const panel = document.createElement("main");
  if (state.document) panel.appendChild(documentBar());
  if (!entry || !entry.editor) {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = "没有带 editor 元数据的组件。";
    panel.appendChild(hint);
    layout.appendChild(panel);
    root.appendChild(layout);
    return;
  }

  const editor: ComponentEditorSpec = entry.editor;
  const header = document.createElement("div");
  header.className = "header";
  const title = editor.titleKey ? state.messages[editor.titleKey] ?? editor.titleKey : entry.type;
  header.innerHTML = `<strong>${title}</strong> <span class="tag">${activeProfile()?.label ?? ""}（${state.selectedProfile}）</span> <span class="tag">${entry.type}</span> <span class="tag">v${entry.version}</span> <span class="tag">${entry.styleNamespaces.join(" / ") || "no style"}</span>`;
  const dirtyMarker = document.createElement("span");
  dirtyMarker.className = "dirty";
  dirtyMarker.textContent = dirty(props(), state.baseline) ? "● 未保存" : "";
  header.appendChild(dirtyMarker);
  panel.appendChild(header);
  panel.appendChild(previewBlock(entry));
  for (const issues of [entry.defaultsIssues, entry.presetIssues]) {
    if (issues.length === 0) continue;
    const warning = document.createElement("pre");
    warning.className = "result";
    warning.textContent = issues.map((issue) => `! ${issue.path} ${issue.message}`).join("\n");
    panel.appendChild(warning);
  }
  if (editor.presets && editor.presets.length > 0) panel.appendChild(presetsBlock(editor));

  const actions = document.createElement("div");
  actions.className = "actions";
  const undoButton = document.createElement("button");
  undoButton.id = "undo";
  undoButton.textContent = "撤销";
  undoButton.disabled = state.history.past.length === 0;
  undoButton.addEventListener("click", applyUndo);
  const redoButton = document.createElement("button");
  redoButton.id = "redo";
  redoButton.textContent = "重做";
  redoButton.disabled = state.history.future.length === 0;
  redoButton.addEventListener("click", applyRedo);
  const copy = document.createElement("button");
  copy.textContent = "复制 props";
  copy.addEventListener("click", () => void copyProps());
  const reset = document.createElement("button");
  reset.textContent = "重置 defaults";
  reset.addEventListener("click", () => {
    const next = structuredClone(editor.defaults ?? {});
    state.history = commit(state.history, next);
    syncDocument(next);
    remember();
    state.result = "";
    render();
  });
  const preview = document.createElement("button");
  preview.textContent = "预览";
  preview.className = "primary";
  preview.addEventListener("click", () => void runPreview());
  const validate = document.createElement("button");
  validate.textContent = "校验 props";
  validate.addEventListener("click", () => void runValidate());
  actions.append(undoButton, redoButton, reset, preview, validate, copy);
  panel.appendChild(actions);
  panel.appendChild(fieldsBlock(editor, entry));

  if (state.result) {
    const result = document.createElement("pre");
    result.className = "result";
    result.textContent = state.result;
    panel.appendChild(result);
  }

  const propsBlock = document.createElement("pre");
  propsBlock.className = "props";
  propsBlock.textContent = JSON.stringify(props(), null, 2);
  panel.appendChild(propsBlock);

  layout.appendChild(panel);
  root.appendChild(layout);
  if (state.playable) mountPreview();
}

function previewBlock(entry: EditorCatalogEntry): HTMLElement {
  const block = document.createElement("div");
  block.className = "preview-block";
  const bar = document.createElement("div");
  bar.className = "preview-bar";
  const label = document.createElement("span");
  label.textContent = "预览";
  const refresh = document.createElement("button");
  refresh.textContent = "刷新预览";
  refresh.addEventListener("click", () => void runPreview());
  const pickerLabel = document.createElement("label");
  pickerLabel.className = "file";
  pickerLabel.textContent = "打开文档";
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = ".json,application/json";
  picker.addEventListener("change", () => void openDocument(picker));
  pickerLabel.appendChild(picker);
  const toggle = document.createElement("button");
  toggle.id = "preview-toggle";
  toggle.textContent = state.previewPlaying ? "暂停" : "播放";
  toggle.addEventListener("click", togglePreview);
  bar.append(label, refresh, pickerLabel, toggle);
  block.appendChild(bar);
  const frame = document.createElement("div");
  frame.className = "preview-frame";
  const stage = document.createElement("div");
  stage.className = "preview-stage";
  frame.appendChild(stage);
  block.appendChild(frame);
  if (state.previewError) {
    const error = document.createElement("pre");
    error.className = "result";
    error.textContent = state.previewError;
    block.appendChild(error);
  }
  if (state.previewIssues.length > 0) {
    const issues = document.createElement("pre");
    issues.className = "result";
    issues.textContent = state.previewIssues
      .map((issue) => {
        if (!issue || typeof issue !== "object") return String(issue);
        const item = issue as { severity?: string; code?: string; message?: string };
        return `${item.severity ?? "info"} ${item.code ?? ""} ${item.message ?? ""}`.trim();
      })
      .join("\n");
    block.appendChild(issues);
  }
  return block;
}

function mountPreview(): void {
  const stage = document.querySelector(".preview-stage") as HTMLDivElement | null;
  const frame = document.querySelector(".preview-frame") as HTMLDivElement | null;
  if (!stage || !frame || !state.playable) return;
  previewStage = stage;
  previewFrame = frame;
  previewStage.style.width = `${VIEWPORT.width}px`;
  previewStage.style.height = `${VIEWPORT.height}px`;
  engine = new PlaybackEngine(state.playable);
  renderer = new WebRenderer(previewStage);
  renderer.mount(engine);
  engine.seek(Math.min(engine.duration * 0.6, 2000));
  renderer.render(engine);
  fitPreview();
  updatePreviewToggle();
}

function fitPreview(): void {
  if (!previewStage || !previewFrame) return;
  const scale = Math.min(previewFrame.clientWidth / VIEWPORT.width, previewFrame.clientHeight / VIEWPORT.height);
  const x = (previewFrame.clientWidth - VIEWPORT.width * scale) / 2;
  const y = (previewFrame.clientHeight - VIEWPORT.height * scale) / 2;
  previewStage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
}

function updatePreviewToggle(): void {
  const button = document.getElementById("preview-toggle");
  if (button) button.textContent = state.previewPlaying ? "暂停" : "播放";
}

function stopPreview(): void {
  if (raf !== undefined) cancelAnimationFrame(raf);
  raf = undefined;
  state.previewPlaying = false;
  updatePreviewToggle();
}

function loop(ts: number): void {
  if (!engine || !renderer || !state.previewPlaying) return;
  if (lastFrame > 0) engine.tick(ts - lastFrame);
  lastFrame = ts;
  renderer.render(engine);
  if (engine.position >= engine.duration) {
    stopPreview();
    return;
  }
  raf = requestAnimationFrame(loop);
}

function togglePreview(): void {
  if (!engine || !renderer || !state.playable) return;
  if (state.previewPlaying) {
    stopPreview();
    return;
  }
  if (engine.position >= engine.duration) engine.seek(0);
  state.previewPlaying = true;
  lastFrame = 0;
  updatePreviewToggle();
  raf = requestAnimationFrame(loop);
}

async function openDocument(picker: HTMLInputElement): Promise<void> {
  const file = picker.files?.[0];
  if (!file) return;
  stopPreview();
  try {
    const parsed: unknown = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { scenes?: unknown }).scenes)) {
      throw new Error("文档缺少 scenes");
    }
    state.document = parsed as SceneDocument;
    state.documentName = file.name;
    const profile = profileForDocument(state.document);
    if (profile) state.selectedProfile = profile.id;
    const nodes = documentNodes(state.document);
    const first = nodes.find((node) => activeProfile()?.components.some((entry) => entry.type === node.componentType)) ?? nodes[0];
    if (first) selectDocumentNode(first.nodeId);
    await runDocumentPreview();
  } catch (err) {
    state.playable = undefined;
    state.previewIssues = [];
    state.previewError = err instanceof Error ? err.message : String(err);
    state.result = `✗ ${state.previewError}`;
    render();
  }
}

function selectDocumentNode(nodeId: string): void {
  state.nodeId = nodeId;
  if (!state.document) return;
  const node = documentNode(state.document, nodeId);
  if (!node) return;
  const profile = profileContaining(node.componentType);
  if (profile) state.selectedProfile = profile.id;
  state.selected = node.componentType;
  state.history = replace(structuredClone(node.props));
  state.baseline = JSON.stringify(state.history.present);
  state.result = "";
  state.playable = undefined;
  state.previewIssues = [];
  state.previewError = "";
  stopPreview();
  remember();
}

async function runDocumentPreview(): Promise<void> {
  if (!state.document) return;
  stopPreview();
  const response = await fetch("/api/preview-document", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ profile: state.selectedProfile, document: state.document }),
  });
  const body = (await response.json()) as PreviewResponse;
  state.playable = body.playable;
  state.previewIssues = body.issues ?? [];
  state.previewError = body.ok ? "" : body.error ?? "文档编译失败";
  state.result = body.ok
    ? `✓ 文档编译通过（${state.document.scenes.length} 幕）`
    : `✗ ${body.error ?? "文档编译失败"}`;
  render();
}

async function saveCurrentDocument(): Promise<void> {
  if (!state.document) return;
  const name = state.documentName || `${state.document.id}.json`;
  try {
    const how = await saveJson(name, `${JSON.stringify(state.document, null, 2)}\n`);
    state.result = how === "download" ? `✓ 已下载 ${name}` : `✓ 已保存 ${name}`;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return;
    state.result = `✗ 保存失败：${err instanceof Error ? err.message : String(err)}`;
  }
  render();
}

async function runPreview(): Promise<void> {
  if (state.document) return runDocumentPreview();
  const entry = activeEntry();
  if (!entry) return;
  stopPreview();
  const response = await fetch("/api/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ profile: state.selectedProfile, type: entry.type, props: props() }),
  });
  const body = (await response.json()) as PreviewResponse;
  state.playable = body.playable;
  state.previewIssues = body.issues ?? [];
  state.previewError = body.ok ? "" : body.error ?? "预览失败";
  state.result = body.ok ? "✓ props 编译通过" : `✗ ${body.error ?? "预览失败"}`;
  render();
}

function applyUndo(): void {
  applyHistory(undo(state.history));
}

function applyRedo(): void {
  applyHistory(redo(state.history));
}

function applyHistory(next: EditHistory<Record<string, unknown>>): void {
  if (next === state.history) return;
  state.history = next;
  syncDocument(next.present);
  remember();
  state.result = "";
  render();
}

async function copyProps(): Promise<void> {
  try {
    await navigator.clipboard.writeText(JSON.stringify(props(), null, 2));
    state.result = "✓ props 已复制";
  } catch {
    state.result = "✗ 复制失败（浏览器拒绝剪贴板）";
  }
  render();
}

window.addEventListener("keydown", (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
  event.preventDefault();
  if (event.shiftKey) applyRedo();
  else applyUndo();
});

window.addEventListener("resize", fitPreview);

function documentBar(): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "document-bar";
  const label = document.createElement("span");
  label.textContent = `文档 ${state.documentName || "(未命名)"}`;
  bar.appendChild(label);
  const select = document.createElement("select");
  for (const node of state.document ? documentNodes(state.document) : []) {
    const option = document.createElement("option");
    option.value = node.nodeId;
    option.textContent = `${node.sceneId}/${node.nodeId} · ${node.componentType}`;
    option.selected = node.nodeId === state.nodeId;
    select.appendChild(option);
  }
  select.addEventListener("change", () => {
    selectDocumentNode(select.value);
    render();
    void runDocumentPreview();
  });
  bar.appendChild(select);
  const save = document.createElement("button");
  save.textContent = "保存文档";
  save.addEventListener("click", () => void saveCurrentDocument());
  bar.appendChild(save);
  const close = document.createElement("button");
  close.textContent = "关闭文档";
  close.addEventListener("click", () => {
    state.document = undefined;
    state.documentName = "";
    state.nodeId = "";
    state.playable = undefined;
    state.previewIssues = [];
    state.previewError = "";
    stopPreview();
    render();
  });
  bar.appendChild(close);
  return bar;
}

function presetsBlock(editor: ComponentEditorSpec): HTMLElement {
  const block = document.createElement("div");
  block.className = "presets";
  const hint = document.createElement("span");
  hint.className = "hint";
  hint.textContent = "预设";
  block.appendChild(hint);
  for (const preset of editor.presets ?? []) {
    const button = document.createElement("button");
    button.textContent = state.messages[preset.labelKey] ?? preset.labelKey;
    button.addEventListener("click", () => {
      const next = structuredClone(preset.props);
      state.history = commit(state.history, next);
      syncDocument(next);
      state.result = "";
      remember();
      render();
      void runPreview();
    });
    block.appendChild(button);
  }
  return block;
}

function fieldsBlock(editor: ComponentEditorSpec, entry: EditorCatalogEntry): HTMLElement {
  const block = document.createElement("div");
  block.className = "fields";
  for (const field of editor.fields) {
    if (visible(field, props())) block.appendChild(fieldInput(field, entry));
  }
  return block;
}

async function runValidate(): Promise<void> {
  const entry = activeEntry();
  if (!entry) return;
  const response = await fetch("/api/validate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ profile: state.selectedProfile, type: entry.type, props: props() }),
  });
  const body = (await response.json()) as ValidateResponse;
  state.result = body.ok ? "✓ props 通过 schema" : `✗ ${body.error ?? "校验失败"}`;
  render();
}

async function main(): Promise<void> {
  const response = await fetch("/api/editor-catalog");
  const body = (await response.json()) as CatalogResponse;
  state.profiles = body.profiles;
  state.messages = body.messages;
  const initial = parseInitialQuery(location.search);
  const saved = initial.type ? undefined : remembered();
  const wantedType = initial.type ?? saved?.type;
  const typed = wantedType ? state.profiles.find((profile) => profile.id === DEFAULT_PROFILE_ID && profile.components.some((entry) => entry.type === wantedType))
    ?? state.profiles.find((profile) => profile.components.some((entry) => entry.type === wantedType)) : undefined;
  const savedProfile = wantedType ? state.profiles.find((profile) => profile.components.some((entry) => entry.type === wantedType))?.id : saved?.profile;
  state.selectedProfile = (initial.profile && state.profiles.some((profile) => profile.id === initial.profile) ? initial.profile : typed?.id ?? savedProfile) ?? state.profiles.find((profile) => profile.id === DEFAULT_PROFILE_ID)?.id ?? state.profiles[0]?.id ?? "";
  const profile = activeProfile();
  const match = wantedType ? profile?.components.find((entry) => entry.type === wantedType) : undefined;
  state.selected = match?.type ?? profile?.components[0]?.type ?? "";
  const savedProps = match && saved?.type === match.type ? saved.props : undefined;
  state.history = replace(structuredClone(initial.props ?? savedProps ?? match?.editor.defaults ?? activeEntry()?.editor.defaults ?? {}));
  state.baseline = JSON.stringify(state.history.present);
  state.result = initial.error
    ? `✗ ${initial.error}`
    : initial.type && !match
      ? `✗ 未知组件：${initial.type}`
      : "";
  render();
  if (!initial.error && (match || !initial.type)) void runPreview();
}

void main();
