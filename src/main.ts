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

const storageKey = "bible-peek:enabled";

export default class BiblePeek extends Plugin {
  onload() {
    const popup = new Popover(Platform.isMobile);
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
    this.registerEvent(this.app.workspace.on("active-leaf-change", dismiss));
    this.registerEvent(this.app.workspace.on("file-open", dismiss));
    this.register(() => {
      enabled = false;
      dismiss();
      for (const refresh of fragments) refresh();
      fragments.clear();
    });
  }
}
