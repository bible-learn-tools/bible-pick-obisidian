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
  commands = new Map();
  cleanups: (() => void)[] = [];
  register(fn: () => void) {
    this.cleanups.push(fn);
  }
  addCommand(cmd: { id: string }) {
    this.commands.set(cmd.id, cmd);
  }
  registerEvent() {}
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
export class MarkdownRenderChild {
  register() {}
}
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
