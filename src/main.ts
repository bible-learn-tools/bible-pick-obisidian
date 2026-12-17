import { MarkdownRenderChild, Plugin } from "obsidian";
import { Popover } from "./popover";
import { editorSupport } from "./editor";
import { decorateReading } from "./reading";

export default class BiblePeek extends Plugin {
  onload() {
    const popup = new Popover();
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
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => popup.close()),
    );
    this.registerEvent(this.app.workspace.on("file-open", () => popup.close()));
    this.register(() => {
      popup.close();
      for (const cleanup of cleanups) cleanup();
      cleanups.clear();
    });
  }
}
