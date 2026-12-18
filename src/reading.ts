import { references } from "./scripture";
import type { Popover } from "./popover";

const excluded =
  "code,pre,a,button,script,style,textarea,svg,.bp-ref,.bp-popover,.metadata-container,.frontmatter,.frontmatter-container,.internal-link,.external-link,.math,.cm-editor";
export function decorateReading(root: HTMLElement, popup: Popover) {
  const doc = root.ownerDocument;
  const nodes: Text[] = [];
  const walker = doc.createTreeWalker(root, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeValue?.includes("【") && !n.parentElement?.closest(excluded))
      nodes.push(n as Text);
  }
  const anchors: HTMLElement[] = [];
  for (const text of nodes) {
    const fragment = doc.createDocumentFragment();
    let offset = 0;
    for (const { from, to, ref } of references(text.data)) {
      const a = doc.createElement("span");
      a.className = "bp-ref";
      a.setAttribute("role", "button");
      a.setAttribute("aria-expanded", "false");
      a.setAttribute("aria-haspopup", "dialog");
      a.tabIndex = 0;
      a.textContent = ref.raw;
      // Use only the native click to open. Reject clicks following a cancelled touch.
      let rejected = false;
      if (popup.mobile) {
        let start = 0,
          x = 0,
          y = 0;
        a.ontouchstart = (e) => {
          start = e.timeStamp;
          rejected = e.touches.length !== 1;
          if (!rejected) {
            x = e.touches[0].clientX;
            y = e.touches[0].clientY;
          }
        };
        a.ontouchmove = (e) => {
          if (
            e.touches.length !== 1 ||
            Math.hypot(e.touches[0].clientX - x, e.touches[0].clientY - y) > 10
          )
            rejected = true;
        };
        a.ontouchcancel = a.oncontextmenu = () => {
          rejected = true;
        };
        a.ontouchend = (e) => {
          if (e.timeStamp - start > 400) rejected = true;
        };
        a.onpointerdown = (e) => {
          if (e.pointerType !== "touch") rejected = false;
        };
      }
      a.onclick = (event) => {
        if (rejected && event.detail !== 0) return;
        const sel = doc.getSelection();
        if (
          sel &&
          !sel.isCollapsed &&
          sel.rangeCount &&
          sel.getRangeAt(0).intersectsNode(a)
        )
          return;
        event.stopPropagation();
        popup.show(a, ref);
      };
      a.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          popup.show(a, ref);
        }
      };
      anchors.push(a);
      fragment.append(text.data.slice(offset, from), a);
      offset = to;
    }
    if (offset) {
      fragment.append(text.data.slice(offset));
      text.replaceWith(fragment);
    }
  }
  if (anchors.length)
    return () => {
      for (const a of anchors) {
        popup.dismiss(a);
        a.onclick = null;
        a.onkeydown = null;
        a.ontouchstart = a.ontouchmove = a.ontouchcancel = a.ontouchend = null;
        a.oncontextmenu = a.onpointerdown = null;
        a.replaceWith(a.textContent ?? "");
      }
    };
}
