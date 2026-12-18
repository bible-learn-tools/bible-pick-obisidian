import {
  MarkdownRenderChild,
  Plugin,
  PluginSettingTab,
  Setting,
} from "obsidian";
import { Popover } from "./popover";
import { editorSupport } from "./editor";
import { decorateReading } from "./reading";

import type { CopyFormat } from "./scripture";

class CopySettings extends PluginSettingTab {
  constructor(private readonly owner: BiblePeek) {
    super(owner.app, owner);
  }
  display() {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName("复制经文格式")
      .setDesc(
        "逐节标注为每节添加出处。整段标注在首行合写出处。单节始终使用【创1:1】格式。",
      )
      .addDropdown((menu) =>
        menu
          .addOption("verse", "逐节标注")
          .addOption("passage", "整段标注")
          .setValue(this.owner.format)
          .onChange(async (value) => {
            this.owner.format = value === "passage" ? "passage" : "verse";
            await this.owner.saveData({ format: this.owner.format });
          }),
      );
  }
}

export default class BiblePeek extends Plugin {
  format: CopyFormat = "verse";
  async onload() {
    const data = await this.loadData();
    if (data?.format === "passage") this.format = "passage";
    this.addSettingTab(new CopySettings(this));
    const popup = new Popover(() => this.format);
    const { extension, command } = editorSupport(popup);
    const cleanups = new Set<() => void>();
    this.registerMarkdownPostProcessor((el, ctx) => {
      const cleanup = decorateReading(el, popup);
      if (!cleanup) return;
      const child = new MarkdownRenderChild(el);
      cleanups.add(cleanup);
      child.register(() => {
        if (cleanups.delete(cleanup)) cleanup();
      });
      ctx.addChild(child);
    });
    this.registerEditorExtension(extension);
    this.addCommand({
      id: "show-at-cursor",
      name: "查看光标处经文",
      editorCheckCallback: command,
    });
    const workspace = this.app.workspace;
    const currentMode = () => workspace.activeLeaf?.getViewState().state?.mode;
    let mode = currentMode();
    this.registerEvent(
      workspace.on("active-leaf-change", () => {
        mode = currentMode();
        popup.close();
      }),
    );
    this.registerEvent(
      workspace.on("layout-change", () => {
        const next = currentMode();
        if (next !== mode) popup.close();
        mode = next;
      }),
    );
    this.registerEvent(this.app.workspace.on("file-open", () => popup.close()));
    this.register(() => {
      popup.close();
      for (const cleanup of cleanups) cleanup();
      cleanups.clear();
    });
  }
}
