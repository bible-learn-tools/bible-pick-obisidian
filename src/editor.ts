import { editorLivePreviewField, editorInfoField, type Editor } from "obsidian";
import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { parse } from "./scripture";
import type { Popover } from "./popover";
import { doubleTap } from "./gestures";
import { popupOnly, type Display } from "./preferences";
import {
  editorReferences,
  passages,
  collapsePassages,
  togglePassage,
} from "./inline-editor";

function live(view: EditorView) {
  return !!view.state.field(editorLivePreviewField, false);
}
function marks(view: EditorView) {
  const out = new RangeSetBuilder<Decoration>();
  if (!live(view)) return out.finish();
  let last = -1;
  for (const range of view.visibleRanges) {
    for (let pos = range.from; pos <= range.to; ) {
      const line = view.state.doc.lineAt(pos);
      pos = line.to + 1;
      if (line.from <= last) continue;
      last = line.from;
      if (!line.text.includes("【")) continue;
      for (const { from, to, ref } of editorReferences(view.state, line)) {
        out.add(
          from,
          to,
          Decoration.mark({
            class: "bp-ref",
            attributes: {
              "data-bp-from": String(from),
              "data-bp-raw": ref.raw,
            },
          }),
        );
      }
    }
  }
  return out.finish();
}
function anchorFor(event: MouseEvent) {
  return (event.target as Element).closest<HTMLElement>(".bp-ref[data-bp-raw]");
}
export function editorSupport(popup: Popover, display: Display = popupOnly) {
  // On mobile, compatibility mousedown events cannot identify a real mouse.
  const pressEvent = popup.mobile ? "pointerdown" : "mousedown";
  const views = new Set<EditorView>();
  function activate(
    view: EditorView,
    anchor: HTMLElement,
    touch = false,
    previewOnly = false,
  ) {
    const ref = parse(anchor.dataset.bpRaw!);
    if (!ref) return;
    display("editor", (mode) => {
      if (
        !views.has(view) ||
        !live(view) ||
        !anchor.isConnected ||
        anchor.dataset.bpRaw !== ref.raw
      )
        return;
      if (!previewOnly && popup.reader?.follow(ref)) return;
      if (ref.kind === "chapters" && popup.reader)
        mode = popup.reader.mode(mode);
      if (mode === "inline") togglePassage(view, popup, anchor, ref);
      else popup.show(anchor, ref, touch);
    });
  }
  const gestures = new Set<ReturnType<typeof doubleTap>>();
  const extension = ViewPlugin.fromClass(
    class {
      decorations;
      taps?: ReturnType<typeof doubleTap>;
      down?: { x: number; y: number };
      constructor(readonly view: EditorView) {
        views.add(view);
        this.decorations = marks(view);
        if (popup.mobile) {
          this.taps = doubleTap(
            view.contentDOM,
            () => view.hasFocus,
            () =>
              !live(view) ||
              view.compositionStarted ||
              !view.state.selection.main.empty,
            (anchor) => activate(view, anchor, true),
          );
          gestures.add(this.taps);
        }
        view.contentDOM.addEventListener(pressEvent, this.press, true);
        if (popup.mobile) {
          view.contentDOM.addEventListener("touchstart", this.clearPress, true);
          view.contentDOM.addEventListener(
            "pointercancel",
            this.clearPress,
            true,
          );
        }
        view.contentDOM.addEventListener("click", this.click, true);
      }
      clearPress = () => {
        this.down = undefined;
      };
      press = (e: MouseEvent) => {
        this.clearPress();
        if (popup.mobile) {
          const source = (e as PointerEvent).pointerType;
          if (source !== "touch") this.taps?.cancel();
          if (source !== "mouse") return;
        }
        if (e.button !== 0 || !anchorFor(e) || this.view.composing) return;
        if (e.altKey) {
          const pos = this.view.posAtCoords({ x: e.clientX, y: e.clientY });
          if (pos !== null) {
            e.preventDefault();
            e.stopPropagation();
            popup.dismiss();
            this.view.focus();
            this.view.dispatch({ selection: { anchor: pos } });
          }
        } else this.down = { x: e.clientX, y: e.clientY };
      };
      click = (e: MouseEvent) => {
        const down = this.down;
        this.down = undefined;
        if (
          !down ||
          (popup.mobile && (e as PointerEvent).pointerType === "touch") ||
          e.altKey ||
          e.shiftKey ||
          e.metaKey ||
          e.ctrlKey ||
          this.view.composing ||
          !this.view.state.selection.main.empty ||
          Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4
        )
          return;
        const a = anchorFor(e);
        if (!a || !live(this.view)) return;
        e.stopPropagation();
        activate(this.view, a);
      };
      update(update: ViewUpdate) {
        const changed =
          live(update.view) !==
          !!update.startState.field(editorLivePreviewField, false);
        if (update.docChanged || changed || !update.state.selection.main.empty)
          this.taps?.cancel();
        if (changed) popup.close(this.view.dom);
        else if (update.docChanged) popup.dismiss(this.view.dom);
        if (
          update.docChanged ||
          update.viewportChanged ||
          syntaxTree(update.startState) !== syntaxTree(update.state) ||
          changed
        )
          this.decorations = marks(this.view);
      }
      destroy() {
        if (this.taps) {
          this.taps.destroy();
          gestures.delete(this.taps);
        }
        views.delete(this.view);
        popup.close(this.view.dom);
        this.view.contentDOM.removeEventListener(pressEvent, this.press, true);
        this.view.contentDOM.removeEventListener(
          "touchstart",
          this.clearPress,
          true,
        );
        this.view.contentDOM.removeEventListener(
          "pointercancel",
          this.clearPress,
          true,
        );
        this.view.contentDOM.removeEventListener("click", this.click, true);
      }
    },
    { decorations: (p) => p.decorations },
  );
  function command(checking: boolean, editor: Editor) {
    for (const view of views) {
      if (
        !live(view) ||
        view.state.field(editorInfoField, false)?.editor !== editor
      )
        continue;
      const pos = view.state.selection.main.head;
      const matches = [
        ...view.contentDOM.querySelectorAll<HTMLElement>(
          ".bp-ref[data-bp-from]",
        ),
      ];
      const anchor =
        matches.find((a) => Number(a.dataset.bpFrom) === pos) ??
        matches.find((a) => {
          const start = Number(a.dataset.bpFrom);
          return pos > start && pos <= start + a.dataset.bpRaw!.length;
        });
      if (!anchor) continue;
      const ref = parse(anchor.dataset.bpRaw!);
      if (!ref) continue;
      if (!checking) activate(view, anchor, false, true);
      return true;
    }
    return false;
  }
  return {
    extension: [passages, extension],
    collapse: (root?: HTMLElement) => {
      for (const view of views)
        if (!root || root.contains(view.dom)) collapsePassages(view);
    },
    command,
    cancelTouches: () => {
      for (const taps of gestures) taps.cancel();
    },
  };
}
