import { references } from "./scripture";
import type { Popover } from "./popover";

// Reading opens on the first click, independently of Live Preview's tap recognizer.
const readingRepeatMs = 350;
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
  const pointers =
    popup.mobile && doc.defaultView
      ? new doc.defaultView.AbortController()
      : undefined;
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
      let openedAt = -Infinity;
      let pointerType = "";
      // Markdown fragments may be rendered before being mounted in an editor.
      const inEditor = () =>
        popup.mobile && !!a.closest(".cm-editor, .markdown-source-view");
      const repeatsOpenTap = (time: number) =>
        time >= openedAt &&
        time - openedAt <= readingRepeatMs &&
        a.getAttribute("aria-expanded") === "true";
      if (popup.mobile) {
        let start = 0,
          x = 0,
          y = 0;
        a.ontouchstart = (e) => {
          if (inEditor()) return;
          pointerType = "touch";
          start = e.timeStamp;
          rejected = e.touches.length !== 1;
          if (!rejected) {
            // Keep the host's double-tap-to-edit handler off this reference.
            // Leave native scrolling, long press and click synthesis enabled.
            e.stopPropagation();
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
          if (inEditor()) return;
          if (e.timeStamp - start > 400) rejected = true;
          if (rejected) return;
          e.stopPropagation();
          // Suppress the second tap's default gesture, never the first click.
          if (e.cancelable && repeatsOpenTap(e.timeStamp)) e.preventDefault();
        };
        a.ondblclick = (e) => {
          if (inEditor()) return;
          e.stopPropagation();
          e.preventDefault();
        };
        a.addEventListener(
          "pointerdown",
          (e) => {
            pointerType = e.pointerType;
            if (e.pointerType !== "touch") rejected = false;
          },
          { signal: pointers?.signal },
        );
      }
      a.onclick = (event) => {
        if (inEditor()) return;
        // Some WebViews emit two ordinary clicks, both with detail === 1.
        const source = (event as PointerEvent).pointerType || pointerType;
        const mobileTap =
          popup.mobile && (source === "touch" || (!source && event.detail > 0));
        pointerType = "";
        if (rejected && (mobileTap || event.detail !== 0)) return;
        const sel = doc.getSelection();
        if (
          sel &&
          !sel.isCollapsed &&
          sel.rangeCount &&
          sel.getRangeAt(0).intersectsNode(a)
        )
          return;
        event.stopPropagation();
        if (mobileTap && repeatsOpenTap(event.timeStamp)) return;
        openedAt = mobileTap ? event.timeStamp : -Infinity;
        popup.show(a, ref);
      };
      a.onkeydown = (e) => {
        if (inEditor()) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          openedAt = -Infinity;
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
      pointers?.abort();
      for (const a of anchors) {
        popup.dismiss(a);
        a.onclick = null;
        a.ondblclick = null;
        a.onkeydown = null;
        a.ontouchstart = a.ontouchmove = a.ontouchcancel = a.ontouchend = null;
        a.oncontextmenu = null;
        a.replaceWith(a.textContent ?? "");
      }
    };
}
