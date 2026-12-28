import { ItemView, Notice, type Plugin, type WorkspaceLeaf } from "obsidian";
import { chapterReference } from "./scripture";
import type { PassageContext } from "./context";
import { bookmark, restore, type Popover } from "./popover";
import { ReaderOptions, type Host, type Point } from "./reader-options";
import type { ScriptureReference } from "./scripture";
import type { Mode } from "./preferences";

export const readerType = "bible-peek-reader";

class ReaderView extends ItemView {
  navigation = false;
  icon = "book-open";
  constructor(
    leaf: WorkspaceLeaf,
    private reader: Reader,
  ) {
    super(leaf);
  }
  getViewType() {
    return readerType;
  }
  getDisplayText() {
    return "经文阅读器";
  }
  async onOpen() {
    this.contentEl.classList.add("bp-reader-host");
    this.reader.checkView(this.leaf);
  }
  onResize() {
    this.reader?.restoreVisible(this.leaf);
  }
  async onClose() {
    this.reader.closed(this.leaf);
  }
}

type Surface = { kind: Host; root: HTMLElement; leaf?: WorkspaceLeaf };
type Session = Surface & {
  box: HTMLElement;
  body: HTMLElement;
  ctx: PassageContext;
  deferred?: { page: ScriptureReference; point: Point };
  highlight?: boolean;
};
type Pending = { leaf?: WorkspaceLeaf; cancelled: boolean };

export class Reader {
  readonly prefs: ReaderOptions;
  private session?: Session;
  private pending?: Pending;
  private locked = false;
  private readonly workspace;
  constructor(
    plugin: Plugin,
    private popup: Popover,
  ) {
    this.prefs = new ReaderOptions(plugin.app);
    this.workspace = plugin.app.workspace;
    popup.reader = this;
    plugin.registerView(readerType, (leaf) => new ReaderView(leaf, this));
    // Workspace restoration and duplicated tabs are not entry points.
    this.workspace.onLayoutReady(() => {
      for (const leaf of this.workspace.getLeavesOfType(readerType))
        this.checkView(leaf);
    });
  }
  get fullscreen() {
    return !!this.session && !this.session.leaf;
  }
  source(anchor: HTMLElement) {
    const leaf = this.workspace.activeLeaf;
    if (!leaf?.view?.containerEl?.contains(anchor)) return;
    const { view } = leaf;
    const file = leaf.getViewState().state?.file;
    return () =>
      view.containerEl.isConnected &&
      leaf.view === view &&
      leaf.getViewState().state?.file === file;
  }
  shown(leaf: WorkspaceLeaf) {
    this.popup.cover(
      leaf.view.containerEl.ownerDocument === document,
      leaf.view.containerEl,
    );
    this.restoreVisible(leaf);
  }
  restoreVisible(leaf: WorkspaceLeaf) {
    const s = this.session;
    if (!s || s.leaf !== leaf || !s.deferred || !s.body.clientHeight) return;
    if (s.ctx.active === s.deferred.page) restore(s.body, s.deferred.point);
    s.deferred = undefined;
  }
  get transitioning() {
    return !!this.pending;
  }
  checkView(leaf: WorkspaceLeaf) {
    if (leaf !== this.pending?.leaf && leaf !== this.session?.leaf)
      void Promise.resolve().then(() => {
        if (leaf.getViewState().type === readerType) leaf.detach();
      });
  }
  mode(mode: Mode) {
    return this.prefs.chapters === "view" ? mode : this.prefs.chapters;
  }
  actions(
    {
      menu,
      hide,
    }: { menu: HTMLElement; hide: (restoreFocus?: boolean) => void },
    body: HTMLElement,
    ctx: PassageContext,
    close: () => void,
  ) {
    const box = body.parentElement!;
    const action = (keep: boolean) => {
      const button = box.ownerDocument.createElement("button");
      button.className = keep ? "bp-keep" : "bp-transfer";
      const label = keep ? "在阅读器中打开" : "转到阅读器";
      const hint = box.ownerDocument.createElement("small");
      hint.textContent = keep ? "保留预览" : "收起预览";
      button.append(label, hint);
      button.title = keep ? "保留来源，两边独立阅读" : "成功后收起这一处预览";
      button.onclick = async () => {
        if (this.pending || !ctx.chapter) return;
        const source = ctx.fork(this.prefs.range);
        source.inheritChoices(this.prefs.choices ? ctx : this.session?.ctx);
        const point = this.prefs.position ? bookmark(body) : undefined;
        const request: Pending = { cancelled: false };
        const run = button.onclick;
        button.textContent = "取消打开";
        button.onclick = () => {
          request.cancelled = true;
        };
        try {
          const success = await this.open(
            request,
            source,
            this.session?.kind ?? this.prefs.host,
            point,
            box,
          );
          if (success && !keep) close();
        } finally {
          button.replaceChildren(label, hint);
          button.onclick = run;
          hide(menu.contains(menu.ownerDocument.activeElement));
        }
      };
      return button;
    };
    const first = action(this.prefs.keep);
    first.classList.add("bp-default");
    menu.prepend(first, action(!this.prefs.keep));
  }

  private remember(s: Session) {
    if (s.ctx.chapter) {
      const point =
        s.deferred?.page === s.ctx.active &&
        !s.body.clientHeight &&
        !s.body.scrollTop
          ? s.deferred.point
          : bookmark(s.body);
      // A manually extended verse may lie outside the citation on restart.
      const anchor =
        s.ctx.extended &&
        point.key &&
        s.ctx.current.rows.find((row) => s.ctx.key(row) === point.key);
      const raw = anchor
        ? chapterReference(s.ctx.active.book, [anchor.chapter]).raw
        : s.ctx.active.raw;
      this.prefs.last = {
        raw,
        point: { key: point.key, scroll: point.scroll, offset: point.offset },
      };
    }
    const win = s.root.ownerDocument.defaultView;
    if (
      s.kind === "window" &&
      s.leaf &&
      win &&
      win.outerWidth &&
      win.outerHeight
    )
      this.prefs.bounds = {
        x: win.screenX,
        y: win.screenY,
        size: { width: win.outerWidth, height: win.outerHeight },
      };
    this.prefs.save();
  }
  private release(s: Session) {
    if (s.leaf) s.leaf.detach();
    else s.root.remove();
  }
  closed(leaf: WorkspaceLeaf) {
    if (this.pending?.leaf === leaf) this.pending.cancelled = true;
    if (this.session?.leaf === leaf) this.close(false);
  }
  close(detach = true) {
    if (this.pending) {
      this.pending.cancelled = true;
      if (detach) this.discard(this.pending);
    }
    const old = this.session;
    this.session = undefined;
    this.locked = false;
    if (old) {
      this.remember(old);
      old.box
        .querySelector(".bp-picker")
        ?.dispatchEvent(
          new old.root.ownerDocument.defaultView!.Event("bp-dispose"),
        );
      if (detach) this.release(old);
    }
    this.popup.cover(false);
  }
  private discard(request: Pending) {
    const leaf = request.leaf;
    if (!leaf) return;
    request.leaf = undefined;
    const type = leaf.getViewState().type;
    if (type === readerType || type === "empty") leaf.detach();
  }
  private async create(kind: Host, request: Pending): Promise<Surface> {
    if (kind === "window" && this.popup.mobile) {
      const root = document.createElement("div");
      root.className = "bp-reader-host bp-fullscreen";
      return { kind, root };
    }
    const ws = this.workspace;
    // getLeaf("tab") operates on the active window. Return to the main window first.
    if (
      kind === "tab" &&
      this.session?.kind === "window" &&
      this.session.leaf
    ) {
      const target = ws.getMostRecentLeaf(ws.rootSplit);
      if (target) ws.setActiveLeaf(target, { focus: false });
    }
    const leaf = (request.leaf =
      kind === "tab"
        ? ws.getLeaf("tab")
        : ws.openPopoutLeaf(this.prefs.bounds));
    await leaf.setViewState({ type: readerType, active: true });
    if (!(leaf.view instanceof ReaderView)) throw Error("阅读器视图不可用");
    return { kind, root: leaf.view.contentEl, leaf };
  }
  private async open(
    request: Pending,
    ctx: PassageContext,
    kind: Host,
    point: Point | undefined,
    source: HTMLElement,
  ) {
    if (this.pending) return false;
    this.pending = request;
    const old = this.session;
    const previous = this.workspace.activeLeaf;
    let next: Surface | undefined;
    let success = false;
    try {
      next = old?.kind === kind ? old : await this.create(kind, request);
      if (request.cancelled) return false;
      if (next.leaf) await this.workspace.revealLeaf(next.leaf);
      if (request.cancelled || !source.isConnected || this.session !== old)
        return false;
      if (
        next.leaf &&
        (!next.root.isConnected || !(next.leaf.view instanceof ReaderView))
      )
        throw Error("阅读器已关闭");
      const session = this.render(next, ctx);
      if (old && old.kind !== kind) {
        if (old.highlight && old.body.classList.contains("bp-extended")) {
          session.highlight = true;
          session.body.classList.add("bp-extended");
        }
      }
      this.mount(session, point);
      success = true;
      if (old && old.kind !== kind) {
        this.remember(old);
        this.release(old);
      }
      this.prefs.host = kind;
      this.prefs.save();
      this.popup.cover(
        kind === "tab" || !next.leaf,
        next.leaf?.view.containerEl,
      );
      session.box.focus({ preventScroll: true });
      return true;
    } catch {
      if (!request.cancelled)
        new Notice(
          success
            ? "阅读器已打开，窗口切换未完成。"
            : "无法打开阅读器，已保留原处。",
        );
      return success;
    } finally {
      this.pending = undefined;
      if (!success) {
        this.discard(request);
        if (previous && previous.view.containerEl.isConnected)
          this.workspace.setActiveLeaf(previous, { focus: false });
      }
    }
  }

  // Following never calls getLeaf/revealLeaf/focus. Only commit a fully rendered page.
  follow(ref: ScriptureReference) {
    const old = this.session;
    if (
      !old ||
      !this.prefs.follow ||
      this.locked ||
      this.pending ||
      ref.kind === "book" ||
      !old.box.isConnected ||
      old.box.querySelector(".bp-picker,.bp-copy-menu")
    )
      return false;
    try {
      const ctx = this.popup.context(ref);
      ctx.inheritChoices(old.ctx);
      const session = this.render(old, ctx);
      session.body.classList.add("bp-extended");
      session.highlight = true;
      this.mount(session, {
        key: ctx.originals.values().next().value,
        offset: 0,
        scroll: 0,
      });
      return true;
    } catch {
      return false;
    }
  }
  private mount(s: Session, point?: Point) {
    const old = this.session;
    if (!s.leaf && !s.root.isConnected) document.body.append(s.root);
    s.root.append(s.box);
    try {
      if (!s.box.isConnected) throw Error("无法挂载阅读器");
      if (point) {
        restore(s.body, point);
        if (!s.body.clientHeight) s.deferred = { page: s.ctx.active, point };
      }
    } catch (error) {
      s.box.remove();
      if (!s.leaf && old?.root !== s.root) s.root.remove();
      throw error;
    }
    if (old?.root === s.root) old.box.remove();
    this.session = s;
    this.prefs.visit(s.ctx);
  }
  private render({ root, leaf, kind }: Surface, ctx: PassageContext): Session {
    const doc = root.ownerDocument;
    const { box, body, close, pin } = this.popup.content(
      doc,
      ctx.ref,
      ctx,
      undefined,
      true,
    );
    box.classList.add("bp-reader");
    box.tabIndex = -1;
    pin.remove();
    close.setAttribute("aria-label", "关闭阅读器");
    if (!leaf) close.textContent = "返回";
    close.onclick = () => this.close();
    box.onkeydown = (e) => {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      e.stopPropagation();
      this.close();
    };
    const tools = doc.createElement("div");
    tools.className = "bp-reader-tools";
    const action = (name: string, run: () => void) => {
      const b = doc.createElement("button");
      b.className = "bp-" + name;
      b.onclick = run;
      tools.append(b);
      return b;
    };
    const follow = action("follow", () => {
      this.prefs.follow = !this.prefs.follow;
      this.prefs.save();
      update();
    });
    const lock = action("lock", () => {
      this.locked = !this.locked;
      update();
    });
    function pressed(b: HTMLButtonElement, value: boolean, text: string) {
      b.textContent = text;
      b.setAttribute("aria-pressed", String(value));
    }
    const update = () => {
      pressed(
        follow,
        this.prefs.follow,
        this.prefs.follow ? "跟随笔记" : "独立阅读",
      );
      follow.title = this.prefs.follow ? "切换为独立阅读" : "启用跟随笔记";
      pressed(lock, this.locked, this.locked ? "已锁定" : "锁定");
      lock.title = this.locked ? "解除锁定" : "暂停跟随";
    };
    update();
    const change = action("switch", () => {
      if (!this.pending)
        void this.open(
          { cancelled: false },
          ctx,
          kind === "window" ? "tab" : "window",
          bookmark(body),
          box,
        );
    });
    change.textContent = kind === "window" ? "转为标签页" : "转为窗口";
    body.before(tools);
    return { root, leaf, kind, box, body, ctx };
  }
}
