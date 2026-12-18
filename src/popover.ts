import {
  formatCopy,
  lookup,
  label,
  type CopyFormat,
  type ScriptureReference,
} from "./scripture";

interface Panel {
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
) {
  const body = doc.createElement("div");
  body.className = "bp-body";
  body.tabIndex = 0;
  const { rows, gaps } = lookup(ref);
  const selected = new Set<number>();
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
    p.setAttribute("aria-checked", "false");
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
  constructor(private readonly format: () => CopyFormat = () => "verse") {}

  private listen(doc?: Document) {
    if (this.doc === doc) return;
    this.doc?.removeEventListener("pointerdown", this.outside, true);
    this.doc?.removeEventListener("scroll", this.scroll, true);
    this.doc?.removeEventListener("keydown", this.key, true);
    this.doc?.defaultView?.removeEventListener("resize", this.resize);
    this.doc = doc;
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
      !this.inside(target) &&
      !this.temporary?.anchor.contains(target) &&
      !this.pinned?.anchor.contains(target)
    )
      this.dismiss();
  };
  private scroll = (e: Event) => {
    if (!this.inside(e.target as Node)) this.dismiss();
  };
  private key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    this.remove(this.temporary ?? this.pinned!, true);
  };
  private resize = () => {
    if (this.pinned) this.place(this.pinned, true);
    if (this.temporary) this.place(this.temporary, true);
  };
  private remove(panel: Panel, restore = false) {
    if (this.pinned === panel) this.pinned = undefined;
    if (this.temporary === panel) this.temporary = undefined;
    const { anchor, box } = panel;
    box.remove();
    if (anchor.hasAttribute("aria-expanded"))
      anchor.setAttribute("aria-expanded", "false");
    if (!this.pinned && !this.temporary) this.listen();
    if (restore && anchor.isConnected)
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

  // Keep the pinned panel still. Fit the second panel beside it or stack on narrow screens.
  private place(panel: Panel, preserve = false) {
    const { box, anchor } = panel;
    const win = box.ownerDocument.defaultView!;
    const w = win.innerWidth,
      h = win.innerHeight;
    const r = anchor.getBoundingClientRect();
    const prev = box.getBoundingClientRect();
    const other = panel === this.temporary ? this.pinned?.box : undefined;
    const clamp = (value: number, max: number) =>
      Math.max(10, Math.min(value, max - 10));
    box.style.width = "";
    box.style.maxHeight = Math.min(h - 20, Math.max(210, h * 0.55)) + "px";
    let x = preserve ? prev.left : r.left;
    let y = preserve ? prev.top : r.bottom + 8;
    if (!preserve && y + box.offsetHeight > h - 10 && r.top > h - r.bottom)
      y = r.top - box.offsetHeight - 8;
    x = clamp(x, w - box.offsetWidth);
    y = clamp(y, h - box.offsetHeight);
    if (other) {
      const p = other.getBoundingClientRect();
      if (
        x < p.right + 10 &&
        x + box.offsetWidth > p.left - 10 &&
        y < p.bottom + 10 &&
        y + box.offsetHeight > p.top - 10
      ) {
        const right = w - p.right - 20,
          left = p.left - 20;
        const below = h - p.bottom - 20,
          above = p.top - 20;
        if (Math.max(right, left) >= Math.min(335, box.offsetWidth)) {
          box.style.width = Math.min(430, Math.max(left, right)) + "px";
          x = right >= left ? p.right + 10 : p.left - 10 - box.offsetWidth;
        } else if (Math.max(above, below) >= Math.min(155, box.offsetHeight)) {
          box.style.maxHeight = Math.max(above, below) + "px";
          y = below >= above ? p.bottom + 10 : p.top - 10 - box.offsetHeight;
        } else {
          const height = Math.max(0, (h - 30) / 2);
          other.style.maxHeight = box.style.maxHeight = height + "px";
          other.style.top = p.top < h / 2 ? "10px" : height + 20 + "px";
          y = p.top < h / 2 ? height + 20 : 10;
        }
      }
    }
    box.style.left = x + "px";
    box.style.top = y + "px";
  }

  show(anchor: HTMLElement, ref: ScriptureReference) {
    const doc = anchor.ownerDocument;
    if (this.doc && this.doc !== doc) this.close();
    // CodeMirror can reuse an existing span for a different reference after edits.
    if (this.pinned?.anchor === anchor && this.pinned.raw === ref.raw) return;
    const wasOpen = this.temporary?.anchor === anchor;
    this.dismiss();
    if (wasOpen) return;
    const box = doc.createElement("section");
    box.className = "bp-popover";
    box.setAttribute("role", "dialog");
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
    const panel = {
      raw: ref.raw,
      box,
      anchor,
      pin,
      owner: anchor.closest<HTMLElement>(".cm-editor") ?? anchor,
    };
    pin.onclick = () => this.toggle(panel);
    close.onclick = () => this.remove(panel, true);
    header.append(group, copy, pin, close);
    box.append(header, buildBody(doc, ref, copy, this.format));
    doc.body.append(box);
    this.temporary = panel;
    this.mark(panel);
    if (anchor.hasAttribute("aria-expanded"))
      anchor.setAttribute("aria-expanded", "true");
    this.place(panel);
    this.listen(doc);
  }
}
