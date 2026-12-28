import { references } from "./scripture";
import type { Popover } from "./popover";
import { popupOnly, type Display } from "./preferences";

// Reading opens on the first click, independently of Live Preview's tap recognizer.
const readingRepeatMs = 350;
const excluded =
  "code,pre,a,button,script,style,textarea,svg,.bp-ref,.bp-panel,.metadata-container,.frontmatter,.frontmatter-container,.internal-link,.external-link,.math,.cm-editor";
export function decorateReading(
  root: HTMLElement,
  popup: Popover,
  display: Display = popupOnly,
) {
  const doc = root.ownerDocument;
  const nodes: Text[] = [];
  const walker = doc.createTreeWalker(root, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeValue?.includes("【") && !n.parentElement?.closest(excluded))
      nodes.push(n as Text);
  }
  const anchors: HTMLElement[] = [];
  const expanded = new Map<HTMLElement, HTMLElement>();
  const paragraph = (a: HTMLElement) =>
    a.closest("p, li, blockquote, h1, h2, h3, h4, h5, h6") ?? a.parentElement!;
  const collapse = (a: HTMLElement) => {
    expanded.get(a)?.remove();
    expanded.delete(a);
    a.setAttribute("aria-expanded", "false");
  };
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
      a.tabIndex = 0;
      a.textContent = ref.raw;
      const activate = () =>
        display("reading", (mode) => {
          if (!a.isConnected || !a.onclick) return;
          if (popup.reader?.follow(ref)) return;
          if (expanded.has(a)) return collapse(a);
          if (ref.kind === "chapters" && popup.reader)
            mode = popup.reader.mode(mode);
          if (mode === "popup") {
            a.setAttribute("aria-haspopup", "dialog");
            return popup.show(a, ref);
          }
          a.removeAttribute("aria-haspopup");
          const box = popup.inline(a, ref, () => collapse(a));
          const block = paragraph(a);
          let after: Element = block;
          for (const prior of anchors) {
            if (prior === a) break;
            const open = expanded.get(prior);
            if (open && paragraph(prior) === block) after = open;
          }
          if (after === root && !root.matches("p,li")) root.append(box);
          else after.after(box);
          expanded.set(a, box);
          a.setAttribute("aria-expanded", "true");
        });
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
        activate();
      };
      a.onkeydown = (e) => {
        if (inEditor()) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          openedAt = -Infinity;
          activate();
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
        collapse(a);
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
