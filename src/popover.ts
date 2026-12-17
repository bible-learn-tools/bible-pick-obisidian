import { lookup, label, type ScriptureReference } from "./scripture";

export class Popover {
  private active?: {
    anchor: HTMLElement;
    box: HTMLElement;
    cleanup: () => void;
  };
  close(within?: HTMLElement, restore = false) {
    const current = this.active;
    if (!current || (within && !within.contains(current.anchor))) return;
    this.active = undefined;
    current.cleanup();
    current.box.remove();
    if (current.anchor.hasAttribute("aria-expanded"))
      current.anchor.setAttribute("aria-expanded", "false");
    if (restore && current.anchor.isConnected)
      (
        current.anchor.closest<HTMLElement>(".cm-content") ?? current.anchor
      ).focus({ preventScroll: true });
  }
  show(anchor: HTMLElement, ref: ScriptureReference) {
    const wasOpen = this.active?.anchor === anchor;
    this.close();
    if (wasOpen) return;
    const doc = anchor.ownerDocument,
      win = doc.defaultView!;
    const box = doc.createElement("section");
    box.className = "bp-popover";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", ref.title);
    const header = doc.createElement("header");
    const group = doc.createElement("div");
    const heading = doc.createElement("strong");
    heading.textContent = ref.title;
    const edition = doc.createElement("small");
    edition.textContent = "新标点和合本";
    group.append(heading, edition);
    const copy = doc.createElement("button"),
      close = doc.createElement("button");
    copy.textContent = "复制经文";
    close.textContent = "×";
    close.className = "bp-close";
    close.setAttribute("aria-label", "关闭经文");
    close.onclick = () => this.close(undefined, true);
    header.append(group, copy, close);
    const body = doc.createElement("div");
    body.className = "bp-body";
    body.tabIndex = 0;
    const { rows, gaps } = lookup(ref);
    const lines = [ref.title + " · 新标点和合本"];
    for (const row of rows) {
      const p = doc.createElement("p"),
        number = doc.createElement("span");
      number.textContent = label(row);
      p.append(number, doc.createTextNode(row.text));
      body.append(p);
      lines.push(number.textContent + " " + row.text);
    }
    if (gaps.length) {
      const note = doc.createElement("small");
      note.textContent = "此版本无独立正文：" + gaps.join("、");
      body.append(note);
      lines.push(note.textContent);
    }
    copy.onclick = async () => {
      try {
        await win.navigator.clipboard.writeText(lines.join("\n"));
        copy.textContent = "已复制";
      } catch {
        copy.textContent = "请手动复制";
      }
    };
    box.append(header, body);
    doc.body.append(box);
    const place = () => {
      if (!anchor.isConnected) {
        this.close();
        return;
      }
      const r = anchor.getBoundingClientRect();
      const w = win.innerWidth,
        h = win.innerHeight;
      const below = h - r.bottom - 18,
        above = r.top - 18;
      const up = below < Math.min(340, h * 0.55) && above > below;
      const space = Math.max(140, up ? above : below);
      box.style.maxHeight =
        Math.min(space, h - 20, Math.max(210, h * 0.55)) + "px";
      const x = Math.min(r.left, w - box.offsetWidth - 10);
      const y = up ? r.top - box.offsetHeight - 8 : r.bottom + 8;
      box.style.left = Math.max(10, x) + "px";
      box.style.top =
        Math.max(10, Math.min(y, h - box.offsetHeight - 10)) + "px";
    };
    const outside = (e: Event) => {
      const target = e.target as Node;
      if (!box.contains(target) && !anchor.contains(target)) this.close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.close(undefined, true);
      }
    };
    const scroll = (e: Event) => {
      if (!box.contains(e.target as Node)) this.close();
    };
    const cleanup = () => {
      doc.removeEventListener("pointerdown", outside, true);
      doc.removeEventListener("keydown", key, true);
      doc.removeEventListener("scroll", scroll, true);
      win.removeEventListener("resize", place);
    };
    this.active = { box, anchor, cleanup };
    if (anchor.hasAttribute("aria-expanded"))
      anchor.setAttribute("aria-expanded", "true");
    place();
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("keydown", key, true);
    doc.addEventListener("scroll", scroll, true);
    win.addEventListener("resize", place);
  }
}
