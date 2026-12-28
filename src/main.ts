import {
  MarkdownRenderChild,
  Modal,
  Notice,
  Platform,
  Plugin,
  PluginSettingTab,
  Setting,
} from "obsidian";
import { Reader, readerType } from "./reader";
import { Popover } from "./popover";
import { editorSupport } from "./editor";
import { decorateReading } from "./reading";

import {
  SharedStore,
  readContext,
  contextKey,
  type ContextOptions,
  type Styles,
  initialDisplay,
  displayKey,
  classic,
  recommended,
  type Preferences,
  type Display,
} from "./preferences";
import { styleRules, styleSettings, emphasisSettings } from "./styles";

const storageKey = "bible-peek:enabled";

export default class BiblePeek extends Plugin {
  private store?: SharedStore;
  onExternalSettingsChange() {
    return this.store?.reload();
  }

  async onload() {
    const saved = await this.loadData();
    const context = readContext(this.app.loadLocalStorage(contextKey));
    const sheets = new Map<Document, HTMLStyleElement>();
    const renderStyles = (styles: Styles) => {
      const css = styleRules(styles, context.emphasis);
      for (const sheet of sheets.values()) sheet.textContent = css;
    };
    const store = (this.store = new SharedStore(
      this,
      ({ styles }) => renderStyles(styles),
      () => {
        new Notice("经文速览配置读写失败，请检查插件设置。");
      },
    ));
    await store.reload(saved ?? null);
    const attach = (doc: Document) => {
      if (sheets.has(doc)) return;
      const sheet = doc.createElement("style");
      sheet.textContent = styleRules(store.value.styles, context.emphasis);
      doc.head.append(sheet);
      sheets.set(doc, sheet);
    };
    attach(document);
    this.registerEvent(
      this.app.workspace.on("window-open", (_, win) => attach(win.document)),
    );
    this.registerEvent(
      this.app.workspace.on("window-close", (_, win) => {
        sheets.get(win.document)?.remove();
        sheets.delete(win.document);
      }),
    );
    this.register(() => {
      for (const sheet of sheets.values()) sheet.remove();
      sheets.clear();
    });
    const saveContext = () => {
      this.app.saveLocalStorage(contextKey, context);
      renderStyles(store.value.styles);
    };
    const popup = new Popover(
      Platform.isMobile,
      () => store.value.format,
      context,
      saveContext,
    );
    const reader = new Reader(this, popup);
    const local = this.app.loadLocalStorage(storageKey);
    let enabled = local !== false;
    const previous = this.app.loadLocalStorage(displayKey);
    // v0.2.3 may leave no trace. Absence of data is not evidence of a new install.
    const upgraded =
      !previous &&
      (typeof local === "boolean" ||
        (!saved?.styles &&
          (saved?.format === "verse" || saved?.format === "passage")));
    let prefs = initialDisplay(previous, upgraded ? "upgrade" : "unknown");
    const remember = (value: Preferences) => {
      prefs = value;
      this.app.saveLocalStorage(displayKey, value);
    };
    // Keep the undecided state distinct from an old enabled flag after a restart.
    if (!previous)
      this.app.saveLocalStorage(displayKey, prefs ?? { pending: true });
    let prompt: Modal | undefined;
    const display: Display = (view, show) => {
      if (prefs) return show(prefs[view]);
      if (prompt || !enabled) return;
      const modal = (prompt = new Modal(this.app));
      modal.setTitle("选择经文展示方式");
      const help = modal.contentEl.ownerDocument.createElement("p");
      help.textContent =
        "选择仅保存在本设备的当前笔记库，稍后可在设置中修改。直接关闭将保留推荐方案。";
      modal.contentEl.append(help);
      const choose = (value: Preferences) => {
        remember(value);
        modal.close();
        show(value[view]);
      };
      new Setting(modal.contentEl)
        .setName("阅读段下展开、编辑弹窗")
        .addButton((b) =>
          b
            .setButtonText("使用推荐方案")
            .setCta()
            .onClick(() => choose(recommended)),
        );
      new Setting(modal.contentEl)
        .setName("阅读和编辑均用弹窗")
        .addButton((b) =>
          b.setButtonText("沿用旧版").onClick(() => choose(classic)),
        );
      modal.onClose = () => {
        if (prompt && !prefs && enabled) remember(recommended);
        prompt = undefined;
      };
      modal.open();
    };
    const { extension, command, cancelTouches, collapse } = editorSupport(
      popup,
      display,
    );
    const collapseAll = (root: HTMLElement) => {
      collapse(root);
      for (const close of root.querySelectorAll<HTMLButtonElement>(
        ".bp-inline .bp-close",
      ))
        close.click();
    };
    const extensions = enabled ? [extension] : [];
    const fragments = new Set<() => void>();
    const dismiss = () => {
      const modal = prompt;
      prompt = undefined;
      modal?.close();
      cancelTouches();
      popup.close();
    };
    const setEnabled = (value: boolean) => {
      if (enabled === value) return;
      enabled = value;
      if (!enabled) reader.close();
      dismiss();
      for (const refresh of fragments) refresh();
      extensions.length = 0;
      if (enabled) extensions.push(extension);
      this.app.workspace.updateOptions();
      this.app.saveLocalStorage(storageKey, enabled);
    };
    this.registerMarkdownPostProcessor((el, ctx) => {
      if (!el.textContent?.includes("【")) return;
      let cleanup: (() => void) | undefined;
      const refresh = () => {
        cleanup?.();
        cleanup = enabled ? decorateReading(el, popup, display) : undefined;
      };
      refresh();
      fragments.add(refresh);
      const child = new MarkdownRenderChild(el);
      child.register(() => {
        if (fragments.delete(refresh)) cleanup?.();
      });
      ctx.addChild(child);
    });
    this.registerEditorExtension(extensions);
    this.addSettingTab(
      new (class extends PluginSettingTab {
        display() {
          this.containerEl.replaceChildren();
          new Setting(this.containerEl)
            .setName("启用经文速览")
            .setDesc(
              "只对本设备上的当前笔记库生效。关闭后，经文引用恢复为普通文字。",
            )
            .addToggle((toggle) =>
              toggle.setValue(enabled).onChange(setEnabled),
            );
          for (const view of ["reading", "editor"] as const) {
            new Setting(this.containerEl)
              .setName(view === "reading" ? "阅读视图" : "实时预览")
              .setDesc("展示方式仅保存在本设备的当前笔记库。")
              .addDropdown((menu) =>
                menu
                  .addOption("inline", "段下展开")
                  .addOption("popup", "弹窗")
                  .setValue((prefs ?? recommended)[view])
                  .onChange((value) => {
                    remember({
                      ...(prefs ?? recommended),
                      [view]: value === "inline" ? "inline" : "popup",
                    });
                    popup.close();
                    if (view === "editor") collapse();
                    else for (const refresh of fragments) refresh();
                  }),
              );
          }
          new Setting(this.containerEl)
            .setName("复制经文格式")
            .setDesc(
              "逐节标注为每节添加出处。整段标注在首行合写出处。单节使用【创1:1】格式，整段标注下复制当前章节使用【创1】格式。",
            )
            .addDropdown((menu) =>
              menu
                .addOption("verse", "逐节标注")
                .addOption("passage", "整段标注")
                .setValue(store.value.format)
                .onChange((value) =>
                  store.edit((data) => {
                    data.format = value === "passage" ? "passage" : "verse";
                  }),
                ),
            );
          reader.prefs.settings(this.containerEl);
          contextSettings(this.containerEl, context, saveContext);
          styleSettings(this.containerEl, store, "reference");
          styleSettings(this.containerEl, store, "body");
          emphasisSettings(this.containerEl, context, saveContext);
        }
      })(this.app, this),
    );
    this.addCommand({
      id: "toggle-preview",
      name: "切换经文速览",
      callback: () => {
        setEnabled(!enabled);
        new Notice(enabled ? "经文速览已开启" : "经文速览已关闭");
      },
    });
    this.addCommand({
      id: "collapse-all",
      name: "全部收起",
      checkCallback: (checking) => {
        const root = this.app.workspace.activeLeaf?.view.containerEl;
        if (!root || !enabled) return false;
        if (!checking) collapseAll(root);
        return true;
      },
    });
    this.addCommand({
      id: "show-at-cursor",
      name: "查看光标处经文",
      editorCheckCallback: (checking, editor) =>
        enabled && command(checking, editor),
    });
    const workspace = this.app.workspace;
    const current = () => workspace.activeLeaf?.getViewState();
    let note = workspace.activeLeaf;
    let path = current()?.state?.file;
    let mode = current()?.state?.mode;
    // Reader tabs and intermediate empty leaves can emit file-open(null).
    // Retain the last actual note identity across those transitions.
    const sync = (file?: string) => {
      const view = current();
      popup.prune();
      if (view?.type === readerType) {
        cancelTouches();
        reader.shown(workspace.activeLeaf!);
        return;
      }
      const next = file ?? view?.state?.file;
      const nextMode = view?.state?.mode;
      if (!next && !nextMode) return;
      if (
        (path && next && next !== path) ||
        (nextMode &&
          nextMode !== mode &&
          (!note || workspace.activeLeaf === note))
      )
        dismiss();
      note = workspace.activeLeaf;
      if (next) path = next;
      if (nextMode) mode = nextMode;
      if (!reader.fullscreen) popup.cover(false);
    };
    this.registerEvent(
      workspace.on("active-leaf-change", () => {
        cancelTouches();
        sync();
      }),
    );
    this.registerEvent(workspace.on("layout-change", () => sync()));
    this.registerEvent(workspace.on("file-open", (file) => sync(file?.path)));
    this.register(() => {
      enabled = false;
      reader.close();
      dismiss();
      for (const refresh of fragments) refresh();
      fragments.clear();
    });
  }
}

function contextSettings(
  root: HTMLElement,
  prefs: ContextOptions,
  save: () => void,
) {
  const group = root.ownerDocument.createElement("div");
  root.append(group);
  function render() {
    group.replaceChildren();
    new Setting(group).setName("上下文延伸").setHeading();
    new Setting(group)
      .setName("启用上下文延伸")
      .setDesc("按本设备和当前笔记库保存。开关及数量在下次打开经文时生效。")
      .addToggle((t) =>
        t.setValue(prefs.enabled).onChange((value) => {
          prefs.enabled = value;
          save();
          render();
        }),
      );
    if (!prefs.enabled) return;
    function count(
      key: "before" | "after" | "autoBefore" | "autoAfter",
      name: string,
      min: number,
    ) {
      new Setting(group).setName(name).addSlider((s) =>
        s
          .setLimits(min, 50, 1)
          .setDynamicTooltip()
          .setValue(prefs[key])
          .onChange((v) => {
            prefs[key] = v;
            save();
          }),
      );
    }
    count("before", "手动向前（条）", 1);
    count("after", "手动向后（条）", 1);
    new Setting(group)
      .setName("自动展示上下文")
      .setDesc("只在首次打开时添加前后文。")
      .addToggle((t) =>
        t.setValue(prefs.automatic).onChange((value) => {
          prefs.automatic = value;
          save();
          render();
        }),
      );
    if (prefs.automatic) {
      count("autoBefore", "自动前文（条）", 0);
      count("autoAfter", "自动后文（条）", 0);
    }
    new Setting(group).setName("定位与重置按钮").addDropdown((m) =>
      m
        .addOptions({
          both: "同时显示",
          locate: "仅定位原文",
          reset: "仅重置范围",
        })
        .setValue(prefs.navigation)
        .onChange((v) => {
          prefs.navigation = v === "locate" || v === "reset" ? v : "both";
          save();
        }),
    );
  }
  render();
}
