import {
  formatCopy,
  lookup,
  label,
  type CopyFormat,
  type ScriptureReference,
} from "./scripture";

interface Panel {
  fromDoubleTap: boolean;
  pane: HTMLElement | null;
  observer?: ResizeObserver;
  anchor: HTMLElement;
  raw: string;
  owner: HTMLElement;
  box: HTMLElement;
  pin: HTMLButtonElement;
}

function buildBody(
  doc: Document,
  ref: ScriptureReference,
  copy: HTMLButtonElement,
  format: () => CopyFormat,
  selected: Set<number>,
) {
  const body = doc.createElement("div");
  body.className = "bp-body";
  body.tabIndex = 0;
  const { rows, gaps } = lookup(ref);
  let revision = 0;
  const caption = () =>
    selected.size ? "复制所选（" + selected.size + "）" : "复制全部";
  copy.textContent = caption();
  rows.forEach((row, i) => {
    const p = doc.createElement("p"),
      number = doc.createElement("span");
    number.textContent = label(row);
    p.append(number, doc.createTextNode(row.text));
    p.tabIndex = 0;
    p.setAttribute("role", "checkbox");
    p.setAttribute("aria-checked", String(selected.has(i)));
    const toggle = () => {
      revision++;
      if (!selected.delete(i)) selected.add(i);
      p.setAttribute("aria-checked", String(selected.has(i)));
      copy.textContent = caption();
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
    body.append(p);
  });
  if (gaps.length) {
    const note = doc.createElement("small");
    note.textContent = "此版本无独立正文：" + gaps.join("、");
    body.append(note);
  }
  copy.onclick = async () => {
    const id = ++revision;
    const chosen = selected.size
      ? rows.filter((_, i) => selected.has(i))
      : rows;
    const text = formatCopy(ref.book, chosen, format());
    try {
      await doc.defaultView!.navigator.clipboard.writeText(text);
      if (id !== revision) return;
      copy.textContent = "已复制";
      doc.defaultView!.setTimeout(() => {
        if (id === revision) copy.textContent = caption();
      }, 1300);
    } catch {
      if (id === revision) copy.textContent = "请手动复制";
    }
  };
  return body;
}

export class Popover {
  private pinned?: Panel;
  private temporary?: Panel;
  private doc?: Document;
  constructor(
    readonly mobile = false,
    private readonly format: () => CopyFormat = () => "verse",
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
    if ((target as Element).closest?.(".bp-inline")) return;
    if (
      !this.inside(target) &&
      !this.temporary?.anchor.contains(target) &&
      !this.pinned?.anchor.contains(target)
    )
      this.dismiss();
  };
  private scroll = (e: Event) => {
    if ((e.target as Element).closest?.(".bp-inline")) return;
    if (this.inside(e.target as Node)) return;
    if (this.mobile) this.resize();
    else this.dismiss();
  };
  private key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    this.remove(this.temporary ?? this.pinned!, true);
  };
  private resize = () => {
    if (this.temporary && !this.temporary.anchor.isConnected) this.dismiss();
    this.layout(true);
  };
  private remove(panel: Panel, restore = false) {
    if (this.pinned === panel) this.pinned = undefined;
    if (this.temporary === panel) this.temporary = undefined;
    const { anchor, box } = panel;
    panel.observer?.disconnect();
    box.remove();
    if (anchor.getAttribute("aria-haspopup") === "dialog")
      anchor.setAttribute("aria-expanded", "false");
    if (!this.pinned && !this.temporary) this.listen();
    else if (this.mobile) this.layout(true);
    if (restore && !panel.fromDoubleTap && anchor.isConnected)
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
      if (!opening && panel.pane) this.close();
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
        ? Math.min((h - 6) / 2, Math.max(155, h * 0.36))
        : Math.min(h, Math.max(220, h * 0.62));
      for (const { box } of panels) {
        box.classList.add("bp-sheet");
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
    box.classList.remove("bp-sheet", "bp-upper");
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

  inline(anchor: HTMLElement, ref: ScriptureReference, collapse: () => void) {
    const selected = new Set<number>();
    const { box, body, pin, close } = this.content(
      anchor.ownerDocument,
      ref,
      selected,
    );
    box.classList.add("bp-inline");
    box.contentEditable = "false";
    close.textContent = "收起";
    close.setAttribute("aria-label", "收起");
    close.onclick = collapse;
    pin.title = "钉住";
    pin.setAttribute("aria-label", pin.title);
    pin.onclick = () => {
      // The reference may have scrolled out of a virtualized editor.
      const target = anchor.isConnected ? anchor : box;
      const top = body.getBoundingClientRect().top;
      const row = Array.from(body.children).findIndex(
        (el) => el.getBoundingClientRect().bottom > top,
      );
      const offset =
        row < 0 ? 0 : body.children[row].getBoundingClientRect().top - top;
      try {
        const result = this.open(target, ref, this.mobile, new Set(selected));
        if (!result) return;
        const next = result.body;
        next.scrollTop = body.scrollTop;
        if (row >= 0)
          next.scrollTop +=
            next.children[row].getBoundingClientRect().top -
            next.getBoundingClientRect().top -
            offset;
      } catch {
        pin.title = "钉住失败，请重试";
        return;
      }
      collapse();
    };
    return box;
  }

  private content(
    doc: Document,
    ref: ScriptureReference,
    selected: Set<number>,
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
    group.append(heading, edition);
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
    const body = buildBody(doc, ref, copy, this.format, selected);
    box.append(header, body);
    return { box, body, pin, close };
  }

  private open(
    anchor: HTMLElement,
    ref: ScriptureReference,
    fromDoubleTap: boolean,
    transfer?: Set<number>,
  ) {
    const doc = anchor.ownerDocument;
    const { box, body, pin, close } = this.content(
      doc,
      ref,
      transfer ?? new Set(),
    );
    box.classList.add("bp-popover");
    box.setAttribute("role", "dialog");
    const panel: Panel = {
      fromDoubleTap,
      pane: this.mobile
        ? anchor.closest<HTMLElement>(".workspace-leaf-content")
        : null,
      raw: ref.raw,
      box,
      anchor,
      pin,
      owner: anchor.closest<HTMLElement>(".cm-editor") ?? anchor,
    };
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
    this.listen(doc);
    return { body };
  }
}
