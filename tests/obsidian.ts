import { StateField } from "@codemirror/state";
export const fakeEditor = {};
export const editorLivePreviewField = StateField.define({
  create: () => true,
  update: (v) => v,
});
export const editorInfoField = StateField.define({
  create: () => ({ editor: fakeEditor }),
  update: (v) => v,
});

// Minimal host surface for exercising plugin startup, commands and the first-use dialog.
export const Platform = { isMobile: false };
export class Plugin {
  app!: {
    workspace: TestWorkspace;
    loadLocalStorage: (key: string) => unknown;
    saveLocalStorage: (key: string, value: unknown) => void;
  };
  commands = new Map();
  cleanups: (() => void)[] = [];
  register(fn: () => void) {
    this.cleanups.push(fn);
  }
  addCommand(cmd: { id: string }) {
    this.commands.set(cmd.id, cmd);
  }
  registerEvent(ref?: () => void) {
    if (ref) this.register(ref);
  }
  registerView(type: string, factory: Function) {
    this.app.workspace.factories.set(type, factory);
    this.register(() => this.app.workspace.factories.delete(type));
  }
  registerEditorExtension(extension: unknown) {
    this.extension = extension;
  }
  registerMarkdownPostProcessor(processor: Function) {
    this.process = processor;
  }
  addSettingTab(tab: unknown) {
    this.tab = tab;
  }
  unload() {
    for (const cleanup of this.cleanups.reverse()) cleanup();
  }
}
export class PluginSettingTab {
  containerEl = document.createElement("div");
}
export class MarkdownRenderChild extends Plugin {}
export class Notice {}
export class Modal {
  contentEl = document.createElement("dialog");
  setTitle(value: string) {
    this.contentEl.title = value;
  }
  open() {
    document.body.append(this.contentEl);
  }
  close() {
    this.contentEl.remove();
    this.onClose();
  }
  onClose() {}
}
export class Setting {
  row = document.createElement("div");
  constructor(parent: HTMLElement) {
    parent.append(this.row);
  }
  setName(label: string) {
    this.row.dataset.name = label;
    return this;
  }
  setDesc() {
    return this;
  }
  setHeading() {
    return this;
  }
  addButton(init: Function) {
    const button = document.createElement("button");
    this.row.append(button);
    init({
      setButtonText(text: string) {
        button.textContent = text;
        return this;
      },
      setCta() {
        return this;
      },
      onClick(fn: () => void) {
        button.onclick = fn;
      },
    });
    return this;
  }
  addDropdown(init: Function) {
    return this.input(init, "text");
  }
  addToggle(init: Function) {
    return this.input(init, "checkbox");
  }
  addSlider(init: Function) {
    return this.input(init, "number");
  }
  addColorPicker(init: Function) {
    return this.input(init, "color");
  }
  input(init: Function, type: string) {
    const el = document.createElement("input");
    el.type = type;
    this.row.append(el);
    init({
      addOption() {
        return this;
      },
      addOptions() {
        return this;
      },
      setLimits() {
        return this;
      },
      setDynamicTooltip() {
        return this;
      },
      setValue(v: string | boolean) {
        if (typeof v === "boolean") el.checked = v;
        else el.value = v;
        return this;
      },
      onChange(fn: Function) {
        el.onchange = () =>
          fn(
            type === "checkbox"
              ? el.checked
              : type === "number"
                ? el.valueAsNumber
                : el.value,
          );
      },
    });
    return this;
  }
}

// Simulate host lifecycle independently from the reading and CodeMirror DOM.
export class ItemView {
  contentEl: HTMLElement;
  containerEl: HTMLElement;
  constructor(readonly leaf: TestLeaf) {
    this.containerEl = leaf.root;
    this.contentEl = leaf.root.ownerDocument.createElement("div");
    this.contentEl.className = "view-content";
    leaf.root.append(this.contentEl);
  }
}
export class TestLeaf {
  view: any;
  type = "markdown";
  mode = "preview";
  file = "练习.md";
  constructor(
    readonly host: TestWorkspace,
    readonly root: HTMLElement,
  ) {
    this.view = { containerEl: root };
  }
  getViewState() {
    return {
      type: this.type,
      state:
        this.type === "markdown" ? { mode: this.mode, file: this.file } : {},
    };
  }
  async setViewState({ type }: { type: string }) {
    this.type = type;
    this.view = this.host.factories.get(type)!(this);
    await this.view.onOpen?.();
    await this.host.opening?.(this);
    this.host.emit("layout-change");
  }
  detach() {
    if (!this.host.leaves.delete(this)) return;
    this.view.onClose?.();
    this.root.remove();
    if (this.host.activeLeaf === this) this.host.setActiveLeaf(this.host.note);
    this.host.emit("layout-change");
  }
}
export class TestWorkspace {
  factories = new Map<string, Function>();
  events = new Map<string, Set<Function>>();
  leaves = new Set<TestLeaf>();
  rootSplit = {};
  note: TestLeaf;
  activeLeaf: TestLeaf;
  opening?: (leaf: TestLeaf) => Promise<void>;
  windowDocument?: Document;
  bounds?: unknown;
  constructor(root: HTMLElement) {
    this.activeLeaf = this.note = new TestLeaf(this, root);
    this.leaves.add(this.note);
  }
  updateOptions() {}
  onLayoutReady(fn: Function) {
    fn();
  }
  on(name: string, fn: Function) {
    if (!this.events.has(name)) this.events.set(name, new Set());
    const set = this.events.get(name)!;
    set.add(fn);
    return () => set.delete(fn);
  }
  emit(name: string, ...args: unknown[]) {
    for (const fn of this.events.get(name) ?? []) fn(...args);
  }
  getLeavesOfType(type: string) {
    return [...this.leaves].filter((l) => l.type === type);
  }
  iterateAllLeaves(fn: Function) {
    this.leaves.forEach((l) => fn(l));
  }
  getMostRecentLeaf() {
    return this.note;
  }
  setActiveLeaf(leaf: TestLeaf) {
    this.activeLeaf = leaf;
    this.emit("active-leaf-change", leaf);
    this.emit(
      "file-open",
      leaf.type === "markdown" ? { path: leaf.file } : null,
    );
  }
  async revealLeaf(leaf: TestLeaf) {
    this.setActiveLeaf(leaf);
  }
  getLeaf(kind: string) {
    const doc =
      (kind === "window" && this.windowDocument) ||
      this.note.root.ownerDocument;
    const el = doc.createElement("aside");
    el.className = "mock-" + kind;
    doc.body.append(el);
    const leaf = new TestLeaf(this, el);
    leaf.type = "empty";
    this.leaves.add(leaf);
    return leaf;
  }
  openPopoutLeaf(bounds: unknown) {
    this.bounds = bounds;
    return this.getLeaf("window");
  }
}
