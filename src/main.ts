import {
  MarkdownRenderChild,
  Notice,
  Platform,
  Plugin,
  PluginSettingTab,
  Setting,
} from "obsidian";
import { Popover } from "./popover";
import { editorSupport } from "./editor";
import { decorateReading } from "./reading";

import type { CopyFormat } from "./scripture";

const storageKey = "bible-peek:enabled";

export default class BiblePeek extends Plugin {
  async onload() {
    const saved = await this.loadData();
    let format: CopyFormat = saved?.format === "passage" ? "passage" : "verse";
    const popup = new Popover(Platform.isMobile, () => format);
    const saveFormat = async (value: string) => {
      format = value === "passage" ? "passage" : "verse";
      await this.saveData({ ...saved, format });
    };
    const { extension, command, cancelTouches } = editorSupport(popup);
    let enabled = this.app.loadLocalStorage(storageKey) !== false;
    const extensions = enabled ? [extension] : [];
    const fragments = new Set<() => void>();
    const dismiss = () => {
      cancelTouches();
      popup.close();
    };
    const setEnabled = (value: boolean) => {
      if (enabled === value) return;
      enabled = value;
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
        cleanup = enabled ? decorateReading(el, popup) : undefined;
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
          new Setting(this.containerEl)
            .setName("复制经文格式")
            .setDesc(
              "逐节标注为每节添加出处。整段标注在首行合写出处。单节始终使用【创1:1】格式。",
            )
            .addDropdown((menu) =>
              menu
                .addOption("verse", "逐节标注")
                .addOption("passage", "整段标注")
                .setValue(format)
                .onChange(saveFormat),
            );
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
      id: "show-at-cursor",
      name: "查看光标处经文",
      editorCheckCallback: (checking, editor) =>
        enabled && command(checking, editor),
    });
    const currentMode = () =>
      this.app.workspace.activeLeaf?.getViewState().state?.mode;
    let mode = currentMode();
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        mode = currentMode();
        dismiss();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        const next = currentMode();
        if (next !== mode) dismiss();
        mode = next;
      }),
    );
    this.registerEvent(this.app.workspace.on("file-open", dismiss));
    this.register(() => {
      enabled = false;
      dismiss();
      for (const refresh of fragments) refresh();
      fragments.clear();
    });
  }
}
