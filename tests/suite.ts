import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import {
  editorInfoField,
  editorLivePreviewField,
  fakeEditor,
} from "./obsidian";
import { decorateReading } from "../src/reading";
import { editorSupport } from "../src/editor";
import { Popover } from "../src/popover";
import { parse, references, label, lookup } from "../src/scripture";
import { books } from "../data/bible.json";
const ref = (s: string) => parse("【" + s + "】")!;
const labels = (s: string) => lookup(ref(s)).rows.map(label);
test("66 books, every full name, alias and every indexed verse", () => {
  assert.equal(Object.keys(books).length, 66);
  let verses = 0;
  for (const [id, b] of Object.entries(books)) {
    for (const a of [b.name, ...b.short]) assert.equal(ref(a + "1:1").book, id);
    for (const [ch, a, z, txt] of JSON.parse(b.rows)) {
      for (let v = a; v <= z; v++) {
        const hit = lookup(ref(b.short[0] + ch + ":" + v)).rows;
        assert.deepEqual(hit, [{ chapter: ch, first: a, last: z, text: txt }]);
        verses++;
      }
    }
  }
  assert.equal(verses, 31092);
});
test("aliases, punctuation, verse order and mixed ranges", () => {
  for (const s of ["创12:1", "创世记12:1", "创世纪12:1", "创 12：1"]) {
    assert.equal(ref(s).title, "创世记 12:1");
    assert.equal(
      lookup(ref(s)).rows[0].text,
      "耶和华对亚伯兰说：「你要离开本地、本族、父家，往我所要指示你的地去。",
    );
  }
  assert.equal(ref("约壹1:9").book, "1JN");
  assert.equal(ref("约3:16").book, "JHN");
  assert.equal(ref("伯1:1").book, "JOB");
  assert.equal(labels("林前13:1-8").length, 8);
  assert.deepEqual(
    labels("创12:1-3,5,8-10"),
    [1, 2, 3, 5, 8, 9, 10].map((n) => "12:" + n),
  );
  assert.deepEqual(labels("创12:1,3,5"), ["12:1", "12:3", "12:5"]);
  assert.deepEqual(labels("创 12 ： 5，1 — 3、 3～4"), [
    "12:5",
    "12:1",
    "12:2",
    "12:3",
    "12:4",
  ]);
  assert.deepEqual(labels("创11:30-12:3"), [
    "11:30",
    "11:31",
    "11:32",
    "12:1",
    "12:2",
    "12:3",
  ]);
  assert.equal(labels("诗119:1-176").length, 176);
  assert.equal([...references("【创12:1】【创12:1】还有【来11:8】")].length, 3);
});
test("invalid, incomplete and reversed ranges are not partially matched", () => {
  for (const s of [
    "创12:21",
    "创51:1",
    "创0:1",
    "创12:",
    "创12:1-",
    "创12:3-1",
    "创12:1-11:31",
    "创12:1,0",
    "创12",
    "创1 2:1",
    "创12:1,21",
    "周会12:1",
    "创12:1\n,3",
    "约5:4",
  ]) {
    assert.equal(ref(s), null, s);
  }
});
test("merged verses and verses outside the main text", () => {
  assert.deepEqual(labels("路1:2"), ["1:1–2"]);
  assert.deepEqual(labels("路1:1-3"), ["1:1–2", "1:3"]);
  assert.deepEqual(lookup(ref("约5:3-5")).gaps, ["5:4"]);
  assert.deepEqual(labels("约5:3-5"), ["5:3", "5:5"]);
});
function page() {
  const { window: w } = new JSDOM("<main></main>", { pretendToBeVisual: true });
  for (const k of [
    "window",
    "document",
    "MutationObserver",
    "HTMLElement",
    "Window",
    "Node",
    "DOMRect",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ]) {
    Object.defineProperty(globalThis, k, { value: w[k], configurable: true });
  }
  w.Range.prototype.getClientRects = () => [];
  w.Range.prototype.getBoundingClientRect = () => new w.DOMRect(0, 0, 5, 16);
  return w;
}
test("reading DOM, exclusions, switching, clipboard, Escape, outside, cleanup", async () => {
  const w = page(),
    d = w.document,
    main = d.querySelector("main")!,
    pop = new Popover();
  main.innerHTML =
    '<p>【创12:1】【来11:8】</p><pre>【创12:1】</pre><code>【创12:1】</code><a>【创12:1】</a><div class="metadata-container">【创12:1】</div>【创12:21】';
  const before = main.innerHTML;
  const cleanup = decorateReading(main, pop)!;
  assert.equal(decorateReading(main, pop), undefined);
  const refs = main.querySelectorAll(".bp-ref");
  assert.equal(refs.length, 2);
  const box = () => d.querySelector(".bp-popover");
  refs[0].click();
  assert.equal(box().querySelector("strong").textContent, "创世记 12:1");
  refs[0].click();
  assert.ok(!box());
  refs[0].click();
  refs[1].click();
  assert.equal(d.querySelectorAll(".bp-popover").length, 1);
  assert.ok(box().textContent.includes("亚伯拉罕因着信"));
  let copied = "";
  Object.defineProperty(w.navigator, "clipboard", {
    value: { writeText: (s: string) => (copied = s) },
  });
  box().querySelector("button").click();
  assert.match(copied, /希伯来书 11:8.*\n11:8 亚伯拉罕/);
  d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
  assert.ok(!box());
  refs[0].dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter" }));
  assert.ok(box());
  main.dispatchEvent(new w.Event("pointerdown", { bubbles: true }));
  assert.ok(!box());
  refs[0].click();
  cleanup();
  assert.equal(main.innerHTML, before);
  assert.ok(!box());
  w.close();
});
test("CodeMirror editor: marks, command, alt click, drag, edits and source mode", () => {
  const w = page(),
    d = w.document,
    main = d.querySelector("main")!;
  const pop = new Popover(),
    { extension, command } = editorSupport(pop);
  const doc =
    "【创12:1】和【来11:8】\n\x60【约3:16】\x60 [【约3:16】](url) [[a|【创1:1】]]\n\x60\x60\x60\n【创12:1】\n\x60\x60\x60";
  const editor = (live: boolean) =>
    new EditorView({
      parent: main,
      state: EditorState.create({
        doc,
        extensions: [
          markdown(),
          editorInfoField,
          ...(live ? [editorLivePreviewField] : []),
          extension,
        ],
      }),
    });
  const v = editor(true);
  const refs = () => main.querySelectorAll(".bp-ref");
  const box = () => d.querySelector(".bp-popover");
  assert.equal(refs().length, 2);
  assert.ok(command(true, fakeEditor));
  assert.ok(!box());
  command(false, fakeEditor);
  assert.ok(box());
  pop.close();
  const a = refs()[0];
  v.posAtCoords = () => 3;
  a.dispatchEvent(
    new w.MouseEvent("mousedown", { bubbles: true, altKey: true }),
  );
  assert.equal(v.state.selection.main.head, 3);
  assert.ok(!box());
  // Block the jsdom-incompatible browser selection default after the plugin's capture handler.
  a.addEventListener("mousedown", (e) => e.stopPropagation());
  a.dispatchEvent(new w.MouseEvent("mousedown", { bubbles: true }));
  a.dispatchEvent(new w.MouseEvent("click", { bubbles: true, clientX: 30 }));
  assert.ok(!box());
  a.dispatchEvent(new w.MouseEvent("mousedown", { bubbles: true }));
  a.click();
  assert.ok(box());
  assert.equal(v.state.doc.toString(), doc);
  v.dispatch({ changes: { from: 2, to: 4, insert: "51" } });
  assert.equal(refs().length, 1);
  assert.ok(!box());
  v.destroy();
  const source = editor(false);
  assert.equal(refs().length, 0);
  assert.equal(command(true, fakeEditor), false);
  source.destroy();
  w.close();
});
function touch(el: Element, type: string, time: number, x = 20, fingers = 1) {
  const w = el.ownerDocument.defaultView!;
  const e = new w.Event(type, { bubbles: true, cancelable: true });
  const t = { clientX: x, clientY: 20 };
  Object.defineProperties(e, {
    timeStamp: { value: time },
    touches: { value: type === "touchend" ? [] : Array(fingers).fill(t) },
    changedTouches: { value: [t] },
  });
  el.dispatchEvent(e);
  return e.defaultPrevented;
}
function tap(el: Element, time: number, x = 20) {
  assert.equal(touch(el, "touchstart", time, x), false);
  return touch(el, "touchend", time + 30, x);
}
function mobileEditor() {
  const w = page(),
    doc = w.document;
  const pop = new Popover(true);
  const support = editorSupport(pop);
  const view = new EditorView({
    doc: "【创12:1】和【来11:8】再读【创12:1】",
    parent: doc.querySelector("main")!,
    extensions: [
      markdown(),
      editorInfoField,
      editorLivePreviewField,
      support.extension,
    ],
  });
  const refs = () => view.dom.querySelectorAll<HTMLElement>(".bp-ref");
  const box = () => doc.querySelector<HTMLElement>(".bp-popover");
  return {
    w,
    doc,
    view,
    refs,
    box,
    support,
    close() {
      view.destroy();
      w.close();
    },
  };
}
test("mobile: first tap stays native, second opens once, close allows the next lookup", () => {
  const { w, view, refs, box, close } = mobileEditor();
  const before = view.state.doc.toString();
  const now = Date.now();
  assert.equal(tap(refs()[0], now), false);
  view.focus();
  assert.ok(view.hasFocus);
  // A touch-generated mouse sequence must not run the desktop handler.
  const a = refs()[0];
  a.addEventListener("mousedown", (e) => e.stopPropagation(), { once: true });
  a.dispatchEvent(new w.MouseEvent("mousedown", { bubbles: true }));
  a.click();
  assert.equal(box(), null);
  assert.equal(tap(refs()[0], now + 150), true);
  assert.match(box()!.textContent!, /创世记 12:1/);
  box()!.querySelector<HTMLButtonElement>(".bp-close")!.click();
  assert.equal(view.hasFocus, false);
  tap(refs()[1], now + 450);
  tap(refs()[1], now + 600);
  assert.match(box()!.textContent!, /希伯来书 11:8/);
  assert.equal(view.state.doc.toString(), before);
  close();
});
test("mobile: focus protects selection even when typing pauses; blur restores lookup", () => {
  const { view, refs, box, close } = mobileEditor();
  view.focus();
  tap(refs()[0], 5000);
  assert.equal(tap(refs()[0], 5200), false);
  assert.ok(view.hasFocus);
  assert.equal(box(), null);
  view.contentDOM.blur();
  tap(refs()[0], 6000);
  tap(refs()[0], 6200);
  assert.ok(box());
  close();
});
test("mobile: veto drag, long press, multitouch, cancellation, text changes and different occurrences", () => {
  const { w, view, refs, box, support, close } = mobileEditor();
  const a = refs()[0];
  tap(a, 0);
  tap(refs()[2], 100);
  assert.equal(box(), null);
  tap(a, 1000);
  tap(a, 1301);
  assert.equal(box(), null);
  tap(a, 2000);
  tap(a, 2100, 50);
  assert.equal(box(), null);
  touch(a, "touchstart", 3000);
  touch(a, "touchend", 3500);
  tap(a, 3600);
  assert.equal(box(), null);
  touch(a, "touchstart", 4000);
  touch(a, "touchmove", 4020, 60);
  touch(a, "touchend", 4050);
  tap(a, 4100);
  assert.equal(box(), null);
  tap(a, 5000);
  touch(a, "touchstart", 5100, 20, 2);
  touch(a, "touchend", 5150);
  assert.equal(box(), null);
  for (const type of ["touchcancel", "beforeinput", "contextmenu"]) {
    support.cancelTouches();
    tap(a, 6000);
    a.dispatchEvent(new w.Event(type, { bubbles: true }));
    tap(a, 6100);
    assert.equal(box(), null);
  }
  tap(a, 7000);
  support.cancelTouches();
  tap(a, 7100);
  assert.equal(box(), null);
  tap(a, 8000);
  view.dispatch({ changes: { from: view.state.doc.length, insert: "。" } });
  tap(refs()[0], 8100);
  assert.equal(box(), null);
  close();
});
test("mobile: IME composition and existing selections prevent lookup", () => {
  const { w, view, refs, box, close } = mobileEditor();
  const a = refs()[0];
  tap(a, 100);
  view.contentDOM.dispatchEvent(
    new w.CompositionEvent("compositionstart", { bubbles: true }),
  );
  assert.ok(view.compositionStarted);
  tap(a, 200);
  tap(a, 300);
  assert.equal(box(), null);
  view.contentDOM.dispatchEvent(
    new w.CompositionEvent("compositionend", { bubbles: true }),
  );
  view.dispatch({ selection: { anchor: 1, head: 3 } });
  tap(refs()[0], 600);
  tap(refs()[0], 750);
  assert.equal(box(), null);
  close();
});
test("mobile reading: single click, cancelled interaction, selected text and cleanup", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  root.textContent = "【创12:1】";
  const pop = new Popover(true);
  const undo = decorateReading(root, pop)!;
  const a = root.querySelector<HTMLElement>(".bp-ref")!;
  const click = () =>
    a.dispatchEvent(new w.MouseEvent("click", { bubbles: true, detail: 1 }));
  const box = () => d.querySelector(".bp-popover");
  touch(a, "touchstart", 0);
  touch(a, "touchmove", 15, 65);
  touch(a, "touchend", 25);
  click();
  assert.equal(box(), null);
  touch(a, "touchstart", 100);
  touch(a, "touchend", 600);
  click();
  assert.equal(box(), null);
  const range = d.createRange();
  range.selectNodeContents(a);
  d.getSelection()!.addRange(range);
  tap(a, 800);
  click();
  assert.equal(box(), null);
  d.getSelection()!.removeAllRanges();
  tap(a, 1000);
  click();
  assert.ok(box());
  undo();
  assert.equal(box(), null);
  assert.equal(root.innerHTML, "【创12:1】");
  w.close();
});
test("mobile layout follows pane and visible viewport, keeps all verses during resize", () => {
  const w = page(),
    d = w.document,
    pane = d.querySelector("main")!;
  pane.className = "workspace-leaf-content";
  let width = 390;
  pane.getBoundingClientRect = () => new w.DOMRect(25, 10, width, 700);
  const viewport = Object.assign(new w.EventTarget(), {
    width: 1000,
    height: 500,
    offsetLeft: 0,
    offsetTop: 0,
  });
  Object.defineProperty(w, "visualViewport", { value: viewport });
  pane.textContent = "【诗119:1-176】【创11:30-12:3】";
  const undo = decorateReading(pane, new Popover(true))!;
  const anchors = pane.querySelectorAll<HTMLElement>(".bp-ref");
  anchors[0].click();
  const box = d.querySelector<HTMLElement>(".bp-sheet")!;
  assert.equal(box.style.width, "390px");
  assert.equal(box.style.left, "25px");
  assert.equal(box.querySelectorAll(".bp-body p").length, 176);
  Object.defineProperty(box, "offsetHeight", { value: 180 });
  viewport.height = 350;
  viewport.dispatchEvent(new w.Event("resize"));
  assert.equal(box.style.top, "170px");
  width = 600;
  w.dispatchEvent(new w.Event("resize"));
  assert.equal(box.classList.contains("bp-sheet"), false);
  assert.equal(box.style.width, "");
  assert.equal(d.querySelectorAll(".bp-popover").length, 1);
  anchors[1].click();
  assert.equal(d.querySelectorAll(".bp-body p").length, 6);
  undo();
  w.close();
});
test("installed bundle uses only host modules and no network or vault writes", () => {
  const js = readFileSync("dist/bible-peek/main.js", "utf8");
  assert.doesNotMatch(js, /\bfetch\(|XMLHttpRequest|\.vault\.|\.adapter\./);
  for (const m of js.matchAll(/require\("([^"]+)"\)/g))
    assert.match(m[1], /^(obsidian|@codemirror\/(state|language|view))$/);
});
