import { Setting, type App, type WorkspaceWindowInitData } from "obsidian";
import { parse, chapterReference } from "./scripture";
import type { PassageContext } from "./context";

export const readerKey = "bible-peek:reader";
export type Host = "tab" | "window";
export type Point = { key?: string; scroll: number; offset: number };
type Position = { raw: string; point: Point };
export class ReaderOptions {
  host: Host = "window";
  chapters: "view" | "inline" | "popup" = "view";
  keep = false;
  position = true;
  range = true;
  choices = true;
  follow = false;
  short = false;
  direct = false;
  record = true;
  recent: string[] = [];
  last?: Position;
  bounds?: WorkspaceWindowInitData;
  private readonly write: () => void;

  constructor(app: Pick<App, "loadLocalStorage" | "saveLocalStorage">) {
    const saved = app.loadLocalStorage(readerKey);
    if (saved?.host === "tab") this.host = "tab";
    if (saved?.chapters === "inline" || saved?.chapters === "popup")
      this.chapters = saved.chapters;
    for (const key of [
      "keep",
      "position",
      "range",
      "choices",
      "follow",
      "short",
      "direct",
      "record",
    ] as const)
      if (typeof saved?.[key] === "boolean") this[key] = saved[key];
    if (Array.isArray(saved?.recent)) {
      for (const raw of saved.recent.slice(0, 20)) {
        const ref = typeof raw === "string" && parse(raw);
        if (
          ref &&
          ref.kind === "chapters" &&
          ref.chapters.length === 1 &&
          !this.recent.includes(raw)
        )
          this.recent.push(raw);
      }
    }
    const last = saved?.last,
      p = last?.point;
    if (
      typeof last?.raw === "string" &&
      parse(last.raw) &&
      Number.isFinite(p?.offset) &&
      Number.isFinite(p.scroll) &&
      (p.key === undefined ||
        (typeof p.key === "string" &&
          /^[A-Z0-9]+:\d+:\d+-\d+:\d+$/.test(p.key)))
    )
      this.last = {
        raw: last.raw,
        point: { key: p.key, offset: p.offset, scroll: p.scroll },
      };
    const b = saved?.bounds;
    if (
      [b?.x, b?.y, b?.size?.width, b?.size?.height].every(Number.isFinite) &&
      b.size.width > 0 &&
      b.size.height > 0
    )
      this.bounds = {
        x: b.x,
        y: b.y,
        size: { width: b.size.width, height: b.size.height },
      };
    this.write = () => {
      const { write, ...data } = this;
      app.saveLocalStorage(readerKey, data);
    };
  }
  save() {
    // A storage failure must never turn a successful transfer into a lost source.
    try {
      this.write();
    } catch {
      console.warn("经文速览无法保存本机阅读偏好");
    }
  }
  visit(ctx: PassageContext) {
    if (!this.record || !ctx.chapter) return;
    const raw = chapterReference(ctx.active.book, [ctx.chapter]).raw;
    if (raw === this.recent[0]) return;
    this.recent = [raw, ...this.recent.filter((r) => r !== raw)].slice(0, 20);
    this.save();
  }
  settings(parent: HTMLElement) {
    const root = parent.ownerDocument.createElement("div");
    parent.append(root);
    new Setting(root).setName("阅读器与章节选择").setHeading();
    new Setting(root).setName("整章引用的原地预览").addDropdown((m) =>
      m
        .addOptions({ view: "跟随当前视图", inline: "段下展开", popup: "弹窗" })
        .setValue(this.chapters)
        .onChange((v) => {
          this.chapters = v === "inline" || v === "popup" ? v : "view";
          this.save();
        }),
    );
    new Setting(root)
      .setName("下次打开阅读器")
      .setDesc("仅通过预览主动打开。切换窗口或标签页后自动记住。")
      .addDropdown((m) =>
        m
          .addOptions({ window: "窗口（移动端全屏）", tab: "标签页" })
          .setValue(this.host)
          .onChange((v) => {
            this.host = v === "tab" ? "tab" : "window";
            this.save();
          }),
      );
    const toggle = (
      key:
        | "keep"
        | "position"
        | "range"
        | "choices"
        | "short"
        | "direct"
        | "record",
      name: string,
      desc: string,
    ) =>
      new Setting(root)
        .setName(name)
        .setDesc(desc)
        .addToggle((t) =>
          t.setValue(this[key]).onChange((v) => {
            this[key] = v;
            this.save();
          }),
        );
    toggle(
      "keep",
      "优先在阅读器中打开",
      "开启后把保留来源的操作排在前面，另一种操作仍可用。",
    );
    toggle(
      "position",
      "继承阅读位置",
      "保留当前页的滚动位置。关闭时从页首开始。",
    );
    toggle("range", "继承上下文范围", "关闭时只带入当前引用或章节。");
    toggle(
      "choices",
      "继承选节",
      "主动打开时替换阅读器的选择，来源为空则清空。关闭时保留阅读器原选节。",
    );
    toggle("short", "使用书卷简称", "用于卷章节选择器和最近阅读。");
    toggle("direct", "点章号直接阅读", "关闭时可以继续选节再确认。");
    toggle(
      "record",
      "记录最近阅读",
      "本设备当前库最多保留 20 章。关闭后停止新增，最后阅读位置单独保存。",
    ).addButton((b) =>
      b.setButtonText("清空最近阅读").onClick(() => {
        this.recent = [];
        this.save();
        b.setButtonText("已清空");
      }),
    );
  }
}
