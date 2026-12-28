import type { Reader } from "./reader";
import type { ReaderOptions } from "./reader-options";
import { picker } from "./picker";
import {
  chapterReference,
  label,
  type CopyFormat,
  type ScriptureReference,
} from "./scripture";

import { copyControls } from "./copy";
import { PassageContext } from "./context";
import { readContext, type ContextOptions } from "./preferences";

interface Panel {
  fromDoubleTap: boolean;
  pane: HTMLElement | null;
  leaf: HTMLElement | null;
  source?: () => boolean;
  observer?: ResizeObserver;
  anchor: HTMLElement;
  raw: string;
  owner: HTMLElement;
  box: HTMLElement;
  pin: HTMLButtonElement;
}

// A scroll caused by anchoring an inline passage must not dismiss an
// unrelated temporary window. Consume only the matching scroll position.
const adjustments = new WeakMap<Element, number>();

export function bookmark(body: HTMLElement) {
  const top = body.getBoundingClientRect().top;
  const first = Array.from(
    body.querySelectorAll<HTMLElement>("p[data-verse]"),
  ).find((el) => el.getBoundingClientRect().bottom > top);
  return {
    top,
    key: first?.dataset.verse,
    offset: first ? first.getBoundingClientRect().top - top : 0,
    scroll: body.scrollTop,
  };
}
export function restore(
  body: HTMLElement,
  point: { key?: string; scroll: number; offset: number },
  screenTop?: number,
) {
  const row =
    point.key && body.querySelector<HTMLElement>(`[data-verse="${point.key}"]`);
  if (!row) {
    body.scrollTop = point.scroll;
    return;
  }
  const top = body.getBoundingClientRect().top;
  const desired = (screenTop ?? top) + point.offset;
  body.scrollTop += row.getBoundingClientRect().top - desired;

  // Short inline passages can grow before their own scrollbar is needed.
  // Compensate only the remaining displacement in the surrounding note.
  if (screenTop === undefined || !body.closest(".bp-inline")) return;
  const delta = row.getBoundingClientRect().top - desired;
  if (Math.abs(delta) < 1) return;
  const scroller =
    body.closest(".cm-scroller, .markdown-preview-view") ??
    body.ownerDocument.scrollingElement;
  if (!scroller) return;
  const previous = scroller.scrollTop;
  scroller.scrollTop += delta;
  if (scroller.scrollTop !== previous)
    adjustments.set(scroller, scroller.scrollTop);
}

// Keep this disclosure inside its own preview, including in a popout document.
function previewActions(box: HTMLElement, nav: HTMLElement) {
  const doc = box.ownerDocument;
  const trigger = doc.createElement("button");
  trigger.className = "bp-actions-toggle";
  trigger.textContent = "更多 ⋯";
  trigger.setAttribute("aria-expanded", "false");
  const menu = doc.createElement("div");
  menu.className = "bp-action-menu";
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "更多操作");
  menu.hidden = true;
  nav.append(trigger);
  box.append(menu);
  function hide(restoreFocus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus && box.isConnected && !box.hidden)
      trigger.focus({ preventScroll: true });
  }
  trigger.onclick = () => {
    if (!menu.hidden) return hide(true);
    menu.style.setProperty(
      "--bp-nav-height",
      box.clientHeight - nav.offsetTop + "px",
    );
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    menu.scrollTop = 0;
    menu
      .querySelector<HTMLButtonElement>("button:not([hidden])")
      ?.focus({ preventScroll: true });
  };
  menu.onkeydown = trigger.onkeydown = (e) => {
    if (menu.hidden) return;
    if (e.isComposing || e.keyCode === 229 || e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    hide(true);
  };
  box.addEventListener("focusout", (e) => {
    const to = e.relatedTarget as Node | null;
    if (to && to !== trigger && !menu.contains(to)) hide();
  });
  box.addEventListener(
    "click",
    (e) => {
      const target = e.target as Node;
      if (!menu.contains(target) && !trigger.contains(target)) hide();
    },
    true,
  );
  return { menu, trigger, hide };
}

function buildBody(
  box: HTMLElement,
  ctx: PassageContext,
  copy: HTMLButtonElement,
  format: () => CopyFormat,
  options: ContextOptions,
  save: () => void,
  layout: () => void,
  prefs?: ReaderOptions,
  reader = false,
) {
  const doc = box.ownerDocument;
  const body = doc.createElement("div");
  body.className = "bp-body";
  body.tabIndex = 0;
  box.append(body);
  const updateCopy = copyControls(box, ctx, copy, format, options, save);
  const { before, after } = options;
  const title = box.querySelector<HTMLButtonElement>(".bp-title")!;
  const heading = title.querySelector("strong")!;
  const nav = doc.createElement("div");
  nav.className = "bp-nav";
  box.append(nav);
  const compact = !!prefs && !reader;
  const enabled = options.enabled;
  let selection: HTMLElement | undefined;
  function showPicker() {
    if (selection) return;
    actions?.hide();
    const cancel = () => {
      if (!ctx.chapter)
        return box.querySelector<HTMLButtonElement>(".bp-close")!.click();
      hidePicker();
      layout();
      title.focus({ preventScroll: true });
    };
    selection = picker(
      doc,
      ctx.active.book,
      ctx.chapter,
      (ref, point) => {
        ctx.navigate(ref);
        refresh();
        if (point) restore(body, point);
        title.focus({ preventScroll: true });
      },
      cancel,
      prefs,
      reader,
      ctx.active.kind === "verses"
        ? ctx.active.ranges[0].start.verse
        : undefined,
    );
    box.append(selection);
    box.classList.add("bp-choosing");
    title.setAttribute("aria-expanded", "true");
    if (box.isConnected) {
      layout();
      // Keep the selected chapter in view without moving the surrounding note.
      const grid = selection.querySelector<HTMLElement>(".bp-chapters")!;
      const selected = grid.querySelector<HTMLElement>(
        '[aria-pressed="true"]',
      )!;
      grid.scrollTop =
        selected.getBoundingClientRect().top -
        grid.getBoundingClientRect().top -
        grid.clientHeight / 2;
      selection.tabIndex = -1;
      selection.focus({ preventScroll: true });
    }
  }
  function hidePicker() {
    selection?.dispatchEvent(new doc.defaultView!.Event("bp-dispose"));
    selection?.remove();
    selection = undefined;
    box.classList.remove("bp-choosing");
    title.setAttribute("aria-expanded", "false");
  }
  function refresh() {
    hidePicker();
    render();
    prefs?.visit(ctx);
    body.scrollTop = 0;
    nav.scrollLeft = 0;
    layout();
  }
  title.onclick = showPicker;

  const controls = doc.createElement("div");
  controls.className = "bp-controls";
  function button(name: string, text: string, action: () => void) {
    const b = doc.createElement("button");
    b.className = "bp-" + name;
    b.textContent = text;
    b.onclick = action;
    return b;
  }
  function extend(before: number, after: number) {
    const point = bookmark(body);
    const height = box.offsetHeight;
    ctx.extend(before, after);
    render();
    // Grow a floating panel upward when prepending. layout clamps to
    // the viewport and keeps the other panel clear. Sheets already grow up.
    if (
      before &&
      box.classList.contains("bp-popover") &&
      !box.classList.contains("bp-sheet")
    )
      box.style.top =
        box.getBoundingClientRect().top + height - box.offsetHeight + "px";
    layout();
    restore(body, point, before ? point.top : undefined);
  }
  const whole = button("whole", compact ? "整章" : "查看整章", () => {
    ctx.navigate(chapterReference(ctx.active.book, [ctx.chapter]));
    refresh();
  });
  const prevChapter = button("prev-chapter", "上一章", () => {
    ctx.turn(-1);
    refresh();
  });
  const nextChapter = button("next-chapter", "下一章", () => {
    ctx.turn(1);
    refresh();
  });
  const back = button("return", "返回原引用", () => {
    ctx.returnToOrigin();
    refresh();
  });
  nav.append(whole, prevChapter, nextChapter, back);
  const previous = button("before", "↑ 前 " + before + " 条", () =>
    extend(before, 0),
  );
  const next = button("after", "↓ 后 " + after + " 条", () => extend(0, after));
  const locate =
    options.navigation === "reset"
      ? null
      : button("locate", "定位原文", () =>
          restore(body, {
            key: ctx.originals.values().next().value,
            offset: 0,
            scroll: 0,
          }),
        );
  const reset =
    options.navigation === "locate"
      ? null
      : button("reset", "重置范围", () => {
          ctx.reset();
          render();
          layout();
          body.scrollTop = 0;
        });
  const actions = compact ? previewActions(box, nav) : undefined;
  if (actions) {
    whole.setAttribute("aria-label", "查看整章");
    nav.classList.add("bp-preview-nav");
  }
  if (enabled) {
    controls.append(previous, next);
    const secondary = actions?.menu ?? controls;
    if (locate) secondary.append(locate);
    if (reset) secondary.append(reset);
    if (actions) nav.prepend(controls);
    else nav.append(controls);
  }
  for (const command of [locate, reset, back])
    command?.addEventListener("click", () => actions?.hide(true));

  function render() {
    const { rows, gaps } = ctx.current;
    heading.textContent = ctx.active.title;
    box.setAttribute("aria-label", ctx.active.title);
    const chapter = ctx.active.kind === "chapters";
    whole.hidden = chapter;
    prevChapter.hidden = nextChapter.hidden = !chapter;
    prevChapter.disabled = !ctx.neighbor(-1);
    nextChapter.disabled = !ctx.neighbor(1);
    back.hidden = ctx.atOrigin;
    previous.hidden = next.hidden = chapter;
    if (actions) {
      // In chapter mode keep the return trip one tap away. A verse picked
      // from a different passage must still have only four primary actions.
      if (chapter) nav.insertBefore(back, actions.trigger);
      else actions.menu.append(back);
      back.textContent =
        chapter && ctx.ref.kind === "verses" ? "返回原节" : "返回原引用";
    }
    if (reset) reset.hidden = chapter || (compact && !ctx.extended);
    if (locate) {
      const first = ctx.originals.values().next().value;
      locate.hidden = chapter
        ? ctx.ref.kind !== "verses" ||
          !rows.some((row) => ctx.key(row) === first)
        : !ctx.atOrigin || (compact && !ctx.extended);
    }
    if (ctx.active.kind === "book") showPicker();
    updateCopy();
    previous.disabled = !ctx.canPrepend;
    next.disabled = !ctx.canAppend;
    const highlight = rows.some((row) => ctx.originals.has(ctx.key(row)));
    body.classList.toggle(
      "bp-extended",
      highlight &&
        (ctx.extended || (!ctx.atOrigin && ctx.ref.kind === "verses")),
    );
    const fragment = doc.createDocumentFragment();
    for (const row of rows) {
      const p = doc.createElement("p"),
        number = doc.createElement("span");
      const key = ctx.key(row);
      p.dataset.verse = key;
      if (ctx.originals.has(key)) p.className = "bp-original";
      number.textContent = label(row);
      p.append(number, doc.createTextNode(row.text));
      p.tabIndex = 0;
      p.setAttribute("role", "checkbox");
      p.setAttribute("aria-checked", String(ctx.selected.has(key)));
      const toggle = () => {
        ctx.toggle(row);
        p.setAttribute("aria-checked", String(ctx.selected.has(key)));
        updateCopy();
      };
      p.onclick = () => {
        const selection = doc.getSelection();
        if (
          selection &&
          !selection.isCollapsed &&
          selection.rangeCount > 0 &&
          selection.getRangeAt(0).intersectsNode(p)
        )
          return;
        toggle();
      };
      p.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (!e.repeat) toggle();
        }
      };
      fragment.append(p);
    }
    if (gaps.length) {
      const note = doc.createElement("small");
      note.textContent = "此版本无独立正文：" + gaps.join("、");
      fragment.append(note);
    }
    body.replaceChildren(fragment);
  }
  render();
  return { body, actions };
}

export class Popover {
  reader?: Reader;
  private covered = false;
  cover(value: boolean, target?: HTMLElement) {
    const source = (this.pinned ?? this.temporary)?.leaf;
    // Side-by-side panes can remain visible while the reader has focus.
    if (
      target &&
      source &&
      (target.ownerDocument !== source.ownerDocument ||
        (source.closest(".workspace-tabs") !==
          target.closest(".workspace-tabs") &&
          source.getClientRects().length))
    )
      value = false;
    if (value === this.covered) return;
    this.covered = value;
    for (const p of [this.pinned, this.temporary]) {
      if (p) p.box.hidden = value;
    }
    if (!value) this.resize();
  }
  prune() {
    for (const panel of [this.temporary, this.pinned]) {
      if (
        panel &&
        (panel.source ? !panel.source() : panel.leaf && !panel.leaf.isConnected)
      )
        this.remove(panel);
    }
  }
  private pinned?: Panel;
  private temporary?: Panel;
  private doc?: Document;
  constructor(
    readonly mobile = false,
    private readonly format: () => CopyFormat = () => "verse",
    private readonly options: ContextOptions = readContext(),
    private readonly save: () => void = () => {},
  ) {}

  private listen(doc?: Document) {
    if (this.doc === doc) return;
    this.doc?.removeEventListener("pointerdown", this.outside, true);
    this.doc?.removeEventListener("scroll", this.scroll, true);
    this.doc?.removeEventListener("keydown", this.key, true);
    this.doc?.defaultView?.removeEventListener("resize", this.resize);
    const previous = this.doc?.defaultView?.visualViewport;
    previous?.removeEventListener("resize", this.resize);
    previous?.removeEventListener("scroll", this.resize);
    this.doc = doc;
    if (this.mobile) {
      doc?.defaultView?.visualViewport?.addEventListener("resize", this.resize);
      doc?.defaultView?.visualViewport?.addEventListener("scroll", this.resize);
    }
    doc?.addEventListener("pointerdown", this.outside, true);
    doc?.addEventListener("scroll", this.scroll, true);
    doc?.addEventListener("keydown", this.key, true);
    doc?.defaultView?.addEventListener("resize", this.resize);
  }
  private inside(target: Node) {
    return (
      this.temporary?.box.contains(target) || this.pinned?.box.contains(target)
    );
  }
  private outside = (e: Event) => {
    const target = e.target as Node;
    if (
      this.covered ||
      (target as Element).closest?.(
        ".bp-inline, .bp-reader, .workspace-tab-header, .workspace-tab-header-container",
      )
    )
      return;
    if (
      !this.inside(target) &&
      !this.temporary?.anchor.contains(target) &&
      !this.pinned?.anchor.contains(target)
    )
      this.dismiss();
  };
  private scroll = (e: Event) => {
    if (
      this.covered ||
      (e.target as Element).closest?.(".bp-inline, .bp-reader")
    )
      return;
    if (this.inside(e.target as Node)) return;
    const scroller =
      e.target === this.doc ? this.doc.scrollingElement : (e.target as Element);
    if (scroller && adjustments.has(scroller)) {
      const position = adjustments.get(scroller);
      adjustments.delete(scroller);
      if (position === scroller.scrollTop) return;
    }
    if (this.mobile) this.resize();
    else this.dismiss();
  };
  private key = (e: KeyboardEvent) => {
    if (
      this.covered ||
      e.key !== "Escape" ||
      e.isComposing ||
      e.keyCode === 229
    )
      return;
    if (
      (e.target as Element).closest?.(
        ".bp-copy-menu, .bp-picker, .bp-reader, .bp-action-menu, .bp-actions-toggle[aria-expanded=true]",
      )
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    this.remove(this.temporary ?? this.pinned!, true);
  };
  private resize = () => {
    if (this.covered) return;
    if (this.temporary && !this.temporary.anchor.isConnected) this.dismiss();
    this.layout(true);
  };
  private remove(panel: Panel, restore = false) {
    if (this.pinned === panel) this.pinned = undefined;
    if (this.temporary === panel) this.temporary = undefined;
    const { anchor, box } = panel;
    panel.observer?.disconnect();
    box
      .querySelector(".bp-picker")
      ?.dispatchEvent(new box.ownerDocument.defaultView!.Event("bp-dispose"));
    box.remove();
    if (anchor.getAttribute("aria-haspopup") === "dialog")
      anchor.setAttribute("aria-expanded", "false");
    if (!this.pinned && !this.temporary) this.listen();
    else if (this.mobile) this.layout(true);
    if (
      restore &&
      !panel.fromDoubleTap &&
      anchor.isConnected &&
      !(this.mobile && anchor.closest(".cm-content"))
    )
      (anchor.closest<HTMLElement>(".cm-content") ?? anchor).focus({
        preventScroll: true,
      });
  }
  dismiss(within?: HTMLElement) {
    const panel = this.temporary;
    if (
      panel &&
      (!within || within.contains(panel.anchor) || within === panel.owner)
    )
      this.remove(panel);
  }
  close(within?: HTMLElement) {
    this.dismiss(within);
    const panel = this.pinned;
    if (
      panel &&
      (!within || within.contains(panel.anchor) || within === panel.owner)
    )
      this.remove(panel);
  }
  private mark(panel: Panel) {
    const pinned = panel === this.pinned;
    panel.box.classList.toggle("bp-pinned", pinned);
    panel.pin.setAttribute("aria-pressed", String(pinned));
    panel.pin.title = pinned ? "取消钉住" : "钉住";
    panel.pin.setAttribute("aria-label", panel.pin.title);
  }
  private toggle(panel: Panel) {
    if (panel === this.pinned) {
      this.dismiss();
      this.pinned = undefined;
      this.temporary = panel;
    } else {
      this.temporary = this.pinned;
      this.pinned = panel;
      if (this.temporary) this.mark(this.temporary);
    }
    this.mark(panel);
  }

  private layout(resizing = false, opening = false) {
    const panel = this.pinned ?? this.temporary;
    if (!panel) return;
    const win = panel.box.ownerDocument.defaultView!;
    const viewport = this.mobile ? win.visualViewport : null;
    const pane = panel.pane?.getBoundingClientRect();
    const vx = viewport?.offsetLeft ?? 0,
      vy = viewport?.offsetTop ?? 0;
    const left = Math.max(vx, pane?.left ?? 0),
      top = Math.max(vy, pane?.top ?? 0);
    const right = Math.min(
      vx + (viewport?.width ?? win.innerWidth),
      pane?.right ?? Infinity,
    );
    const bottom = Math.min(
      vy + (viewport?.height ?? win.innerHeight),
      pane?.bottom ?? Infinity,
    );
    const w = right - left,
      h = bottom - top;
    if (w <= 0 || h <= 0) {
      if (
        !opening &&
        panel.pane &&
        !this.covered &&
        !this.reader?.transitioning
      )
        this.close();
      return false;
    }
    const both = this.pinned && this.temporary;
    if (this.mobile && w < 600) {
      // Use creation order for stacking. Exchanging the pin must not move either sheet.
      const panels = both ? [this.pinned!, this.temporary!] : [panel];
      if (both && panels[0].box.compareDocumentPosition(panels[1].box) & 2)
        panels.reverse();
      let edge = bottom;
      const height = both
        ? Math.min((h - 6) / 2, Math.max(210, h * 0.38))
        : Math.min(h, Math.max(220, h * 0.62));
      for (const { box } of panels) {
        box.classList.add("bp-sheet");
        box.classList.toggle("bp-compact", height < 225);
        box.classList.toggle("bp-upper", edge < bottom);
        box.style.width = w + "px";
        box.style.left = left + "px";
        box.style.maxHeight = Math.max(0, height) + "px";
        edge -= box.offsetHeight;
        box.style.top = edge + "px";
        edge -= 6;
      }
      return;
    }
    const bounds = { left, top, right, bottom };
    if (this.pinned && resizing) this.place(this.pinned, bounds, true);
    if (this.temporary)
      this.place(this.temporary, bounds, resizing && !this.mobile);
  }

  private place(
    panel: Panel,
    bounds: { left: number; top: number; right: number; bottom: number },
    preserve: boolean,
  ) {
    const { box, anchor } = panel;
    const { left: x0, top: y0, right: x1, bottom: y1 } = bounds;
    const w = x1 - x0,
      h = y1 - y0;
    if (box.classList.contains("bp-sheet")) preserve = false;
    box.classList.remove("bp-sheet", "bp-upper", "bp-compact");
    const r = anchor.getBoundingClientRect();
    const prev = box.getBoundingClientRect();
    const other = panel === this.temporary ? this.pinned?.box : undefined;
    const clamp = (value: number, min: number, max: number) =>
      Math.max(min + 10, Math.min(value, max - 10));
    box.style.width = "";
    box.style.maxHeight = Math.min(h - 20, Math.max(210, h * 0.55)) + "px";
    let x = preserve ? prev.left : r.left;
    let y = preserve ? prev.top : r.bottom + 8;
    if (
      !preserve &&
      y + box.offsetHeight > y1 - 10 &&
      r.top - y0 > y1 - r.bottom
    )
      y = r.top - box.offsetHeight - 8;
    x = clamp(x, x0, x1 - box.offsetWidth);
    y = clamp(y, y0, y1 - box.offsetHeight);
    if (other) {
      const p = other.getBoundingClientRect();
      if (
        x < p.right + 10 &&
        x + box.offsetWidth > p.left - 10 &&
        y < p.bottom + 10 &&
        y + box.offsetHeight > p.top - 10
      ) {
        const right = x1 - p.right - 20,
          left = p.left - x0 - 20;
        const below = y1 - p.bottom - 20,
          above = p.top - y0 - 20;
        if (Math.max(right, left) >= Math.min(335, box.offsetWidth)) {
          box.style.width = Math.min(430, Math.max(left, right)) + "px";
          x = right >= left ? p.right + 10 : p.left - 10 - box.offsetWidth;
        } else if (Math.max(above, below) >= Math.min(155, box.offsetHeight)) {
          box.style.maxHeight = Math.max(above, below) + "px";
          y = below >= above ? p.bottom + 10 : p.top - 10 - box.offsetHeight;
        } else {
          const height = Math.max(0, (h - 30) / 2);
          other.style.maxHeight = box.style.maxHeight = height + "px";
          const upper = p.top - y0 < h / 2;
          other.style.top = y0 + (upper ? 10 : height + 20) + "px";
          y = y0 + (upper ? height + 20 : 10);
        }
      }
    }
    box.style.left = x + "px";
    box.style.top = y + "px";
  }

  show(anchor: HTMLElement, ref: ScriptureReference, fromDoubleTap = false) {
    const doc = anchor.ownerDocument;
    if (this.doc && this.doc !== doc) this.close();
    // CodeMirror can reuse an existing span for a different reference after edits.
    if (this.pinned?.anchor === anchor && this.pinned.raw === ref.raw) return;
    const wasOpen = this.temporary?.anchor === anchor;
    this.dismiss();
    if (wasOpen) return;
    this.open(anchor, ref, fromDoubleTap);
  }

  inline(
    anchor: HTMLElement,
    ref: ScriptureReference,
    collapse: () => void,
    measure?: () => void,
  ) {
    const { box, body, pin, close, ctx, actions } = this.content(
      anchor.ownerDocument,
      ref,
      undefined,
      measure,
    );
    box.classList.add("bp-inline");
    box.contentEditable = "false";
    close.textContent = "收起";
    close.setAttribute("aria-label", "收起");
    close.onclick = collapse;
    if (actions) this.reader?.actions(actions, body, ctx, collapse);
    this.reader?.prefs.visit(ctx);
    pin.title = "钉住";
    pin.setAttribute("aria-label", pin.title);
    pin.onclick = () => {
      // The reference may have scrolled out of a virtualized editor.
      const target = anchor.isConnected ? anchor : box;
      const point = bookmark(body);
      try {
        const result = this.open(target, ref, this.mobile, ctx);
        if (!result) return;
        restore(result.body, point);
      } catch {
        pin.title = "钉住失败，请重试";
        return;
      }
      collapse();
    };
    return box;
  }

  context(ref: ScriptureReference) {
    const opts = this.options;
    const auto = opts.enabled && opts.automatic;
    return new PassageContext(
      ref,
      auto ? opts.autoBefore : 0,
      auto ? opts.autoAfter : 0,
    );
  }

  content(
    doc: Document,
    ref: ScriptureReference,
    transfer?: PassageContext,
    measure?: () => void,
    reader = false,
  ) {
    const box = doc.createElement("section");
    box.className = this.mobile ? "bp-panel bp-mobile" : "bp-panel";
    box.setAttribute("aria-label", ref.title);
    const header = doc.createElement("header"),
      group = doc.createElement("div");
    const heading = doc.createElement("strong"),
      edition = doc.createElement("small");
    heading.textContent = ref.title;
    edition.textContent = "和合本";
    const title = doc.createElement("button");
    title.className = "bp-title";
    title.title = "选择书卷、章、节";
    title.setAttribute("aria-expanded", "false");
    title.append(heading);
    group.append(title, edition);
    const copy = doc.createElement("button"),
      pin = doc.createElement("button"),
      close = doc.createElement("button");
    copy.className = "bp-copy";
    pin.className = "bp-pin";
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = doc.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", "M8 3h8l-1 9 4 3v1H5v-1l4-3zM12 16v6");
    svg.append(path);
    pin.append(svg);
    close.textContent = "×";
    close.className = "bp-close";
    close.setAttribute("aria-label", "关闭经文");
    header.append(group, copy, pin, close);
    box.append(header);
    const opts = this.options;
    const ctx = transfer ?? this.context(ref);
    const { body, actions } = buildBody(
      box,
      ctx,
      copy,
      this.format,
      opts,
      this.save,
      () => {
        if (box.classList.contains("bp-popover")) this.layout(true);
        else measure?.();
      },
      this.reader?.prefs,
      reader,
    );
    return { box, body, pin, close, ctx, actions };
  }

  private open(
    anchor: HTMLElement,
    ref: ScriptureReference,
    fromDoubleTap: boolean,
    transfer?: PassageContext,
  ) {
    const doc = anchor.ownerDocument;
    const { box, body, pin, close, ctx, actions } = this.content(
      doc,
      ref,
      transfer,
    );
    box.classList.add("bp-popover");
    box.setAttribute("role", "dialog");
    const panel: Panel = {
      fromDoubleTap,
      leaf: anchor.closest<HTMLElement>(".workspace-leaf"),
      source: this.reader?.source(anchor),
      pane: this.mobile
        ? anchor.closest<HTMLElement>(".workspace-leaf-content")
        : null,
      raw: ref.raw,
      box,
      anchor,
      pin,
      owner: anchor.closest<HTMLElement>(".cm-editor") ?? anchor,
    };
    if (actions)
      this.reader?.actions(actions, body, ctx, () => this.remove(panel));
    pin.onclick = () => this.toggle(panel);
    close.onclick = () => this.remove(panel, true);
    if (this.doc && this.doc !== doc) this.close();
    const previous = this.temporary;
    try {
      doc.body.append(box);
      if (!box.isConnected) return;
      const Observer = doc.defaultView?.ResizeObserver;
      if (this.mobile && Observer) {
        panel.observer = new Observer(this.resize);
        if (panel.pane) panel.observer.observe(panel.pane);
        panel.observer.observe(box);
      }
      this.temporary = panel;
      this.mark(panel);
      if (this.layout(false, true) === false || !box.isConnected) {
        this.temporary = previous;
        panel.observer?.disconnect();
        box.remove();
        return;
      }
    } catch (error) {
      this.temporary = previous;
      panel.observer?.disconnect();
      box.remove();
      throw error;
    }
    if (previous) this.remove(previous);
    if (anchor.getAttribute("aria-haspopup") === "dialog")
      anchor.setAttribute("aria-expanded", "true");
    if (transfer) this.toggle(panel);
    this.reader?.prefs.visit(ctx);
    this.listen(doc);
    return { body };
  }
}
