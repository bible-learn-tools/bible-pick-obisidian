import { editorLivePreviewField } from "obsidian";
import { syntaxTree } from "@codemirror/language";
import {
  StateEffect,
  StateField,
  type EditorState,
  type Line,
} from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { references, type ScriptureReference } from "./scripture";
import type { Popover } from "./popover";

// The same exclusion rules apply when editing around an already open passage.
export function* editorReferences(state: EditorState, line: Line) {
  const excluded = [
    ...line.text.matchAll(
      /\[\[[^\n]*?\]\]|\[[^\]\n]*\](?:\([^)]*\)|\[[^\]]*\])|\x60+[^\x60]*\x60+/g,
    ),
  ];
  for (const hit of references(line.text)) {
    const from = line.from + hit.from,
      to = line.from + hit.to;
    if (
      excluded.some(
        (m) => m.index! < hit.to && m.index! + m[0].length > hit.from,
      )
    )
      continue;
    let blocked = false;
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        if (
          node.from < to &&
          node.to > from &&
          /code|link|url|frontmatter|metadata|comment|math|image|embed|yaml/i.test(
            node.name,
          )
        ) {
          blocked = true;
          return false;
        }
      },
    });
    if (!blocked) yield { from, to, ref: hit.ref };
  }
}

class Passage extends WidgetType {
  private box?: HTMLElement;
  constructor(
    readonly anchor: HTMLElement,
    readonly ref: ScriptureReference,
    readonly popup: Popover,
  ) {
    super();
  }
  toDOM(view: EditorView) {
    // Reuse the same choices and scroll position after viewport recycling.
    return (this.box ??= this.popup.inline(
      this.anchor,
      this.ref,
      () => {
        view.dispatch({ effects: remove.of(this) });
      },
      () => view.requestMeasure(),
    ));
  }
}
interface Entry {
  from: number;
  widget: Passage;
}
const add = StateEffect.define<Entry>();
const remove = StateEffect.define<Passage | null>();

function blockEnd(state: EditorState, from: number) {
  const tree = syntaxTree(state);
  for (let node = tree.resolveInner(from, 1); node; ) {
    if (node.name === "Paragraph") return node.to;
    if (!node.parent) break;
    node = node.parent;
  }
  // Obsidian can expose a flat Markdown tree instead of Paragraph nodes.
  let line = state.doc.lineAt(from);
  while (line.number < state.doc.lines) {
    const next = state.doc.line(line.number + 1);
    if (/^\s*(?:$|#{1,6}\s|>|[-+*]\s|\d+[.)]\s|\x60{3}|~{3})/.test(next.text))
      break;
    line = next;
  }
  return line.to;
}

// Block widgets must be supplied directly from state, before viewport layout.
const passages = StateField.define<readonly Entry[]>({
  create: () => [],
  update(entries, tr) {
    if (!tr.state.field(editorLivePreviewField, false))
      return entries.length ? [] : entries;
    if (tr.docChanged && entries.length) {
      entries = entries.flatMap(({ from, widget }) => {
        const mapped = tr.changes.mapPos(from, 1);
        const raw = widget.ref.raw;
        const line = tr.newDoc.lineAt(mapped);
        return Array.from(editorReferences(tr.state, line)).some(
          (hit) => hit.from === mapped && hit.ref.raw === raw,
        )
          ? [{ from: mapped, widget }]
          : [];
      });
    }
    for (const effect of tr.effects) {
      if (effect.is(add))
        entries = [...entries, effect.value].sort((a, b) => a.from - b.from);
      if (effect.is(remove))
        entries = effect.value
          ? entries.filter((e) => e.widget !== effect.value)
          : [];
    }
    return entries;
  },
  provide: (field) =>
    EditorView.decorations.compute([field, "doc"], (state) =>
      Decoration.set(
        state
          .field(field)
          .map(({ from, widget }) =>
            Decoration.widget({ widget, block: true, side: 1 }).range(
              blockEnd(state, from),
            ),
          ),
        true,
      ),
    ),
});
export function togglePassage(
  view: EditorView,
  popup: Popover,
  anchor: HTMLElement,
  ref: ScriptureReference,
) {
  const from = Number(anchor.dataset.bpFrom);
  if (view.state.sliceDoc(from, from + ref.raw.length) !== ref.raw) return;
  const current = view.state.field(passages).find((e) => e.from === from);
  view.dispatch({
    effects: current
      ? remove.of(current.widget)
      : add.of({ from, widget: new Passage(anchor, ref, popup) }),
  });
}
export function collapsePassages(view: EditorView) {
  if (view.state.field(passages, false)?.length)
    view.dispatch({ effects: remove.of(null) });
}
export { passages };
