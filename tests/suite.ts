import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { EditorView } from "@codemirror/view";
import { EditorState, StateEffect } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import {
  editorInfoField,
  editorLivePreviewField,
  fakeEditor,
  TestWorkspace,
  Platform,
} from "./obsidian";
import { decorateReading } from "../src/reading";
import { editorSupport } from "../src/editor";
import { Popover } from "../src/popover";
import BiblePeek from "../src/main";
import {
  displayKey,
  readContext,
  contextKey,
  recommended,
  classic,
  initialDisplay,
  SharedStore,
} from "../src/preferences";
import { copyText } from "../src/copy";
import {
  index,
  parseLocation,
  parse,
  references,
  label,
  lookup,
  formatCopy,
} from "../src/scripture";
import { PassageContext } from "../src/context";
import { books } from "../data/bible.json";
const ref = (s: string) => parse("【" + s + "】")!;
const labels = (s: string) => lookup(ref(s)).rows.map(label);
test("v0.4.1 05c: a book requires no text and a chapter sequence decodes only visited pages", () => {
  const ps = index("PSA");
  const book = new PassageContext(ref("诗篇"));
  assert.equal(book.current.rows.length, 0);
  assert.equal(ps.positions.size, 0);
  const sequence = new PassageContext(ref("诗1-150"), 3, 3);
  assert.equal(sequence.current.rows.length, 6);
  assert.equal(ps.positions.size, 6);
  sequence.turn(1);
  assert.equal(ps.positions.size, 18);
  sequence.turn(-1);
  assert.equal(ps.positions.size, 18);
  // Enter the second half of a merged row before accessing its starting chapter.
  const john = new PassageContext(ref("约8"));
  assert.equal(label(john.current.rows[0]), "7:53–8:1");
  assert.equal(john.current.rows[0], lookup(ref("约7")).rows.at(-1));
});

test("66 books, every full name, alias and every indexed verse", () => {
  assert.equal(Object.keys(books).length, 66);
  let verses = 0;
  for (const [id, b] of Object.entries(books)) {
    for (const a of [b.name, ...b.short]) assert.equal(ref(a + "1:1").book, id);
    for (const [ch, a, z, txt, endChapter = ch] of b.chunks.flatMap((chunk) =>
      JSON.parse(chunk.rows),
    )) {
      for (let c = ch; c <= endChapter; c++) {
        for (
          let v = c === ch ? a : 1;
          v <= (c === endChapter ? z : b.lengths[c - 1]);
          v++
        ) {
          const hit = lookup(ref(b.short[0] + c + ":" + v)).rows;
          assert.deepEqual(hit, [
            { chapter: ch, first: a, last: z, text: txt, endChapter },
          ]);
          verses++;
        }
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
      "耶和华对亚伯兰说：你要离开本地、本族、父家，往我所要指示你的地去。",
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
  assert.ok(box().textContent.includes("亚伯拉罕因著信"));
  let copied = "";
  Object.defineProperty(w.navigator, "clipboard", {
    value: { writeText: (s: string) => (copied = s) },
  });
  box().querySelector(".bp-copy").click();
  assert.match(copied, /^【来11:8】 亚伯拉罕/);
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
test("mobile editor: only an explicit mouse pointer can start a single-click lookup", () => {
  const { w, refs, box, close } = mobileEditor();
  const a = refs()[0];
  a.addEventListener("mousedown", (e) => e.stopPropagation());
  function click(pointerType?: string) {
    if (pointerType !== undefined) {
      const down = new w.MouseEvent("pointerdown", { bubbles: true });
      Object.defineProperty(down, "pointerType", { value: pointerType });
      a.dispatchEvent(down);
    }
    a.dispatchEvent(new w.MouseEvent("mousedown", { bubbles: true }));
    a.dispatchEvent(new w.MouseEvent("click", { bubbles: true, detail: 1 }));
  }
  // No touchstart delivered, or WebView compatibility events arriving late.
  for (const source of ["touch", "", undefined, "pen"]) {
    click(source);
    assert.equal(box(), null);
  }
  tap(a, 10);
  click();
  assert.equal(box(), null);
  tap(a, 150);
  assert.ok(box());
  click();
  assert.ok(box());
  box()!.querySelector<HTMLButtonElement>(".bp-close")!.click();
  click("mouse");
  assert.ok(box());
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
function readingClick(el: HTMLElement, time: number, detail = 1) {
  const w = el.ownerDocument.defaultView!;
  const click = new w.MouseEvent("click", { bubbles: true, detail });
  Object.defineProperty(click, "timeStamp", { value: time });
  el.dispatchEvent(click);
}
test("mobile reading B01–B03: immediate open, double tap keeps the same panel, later tap closes", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  root.textContent = "【创12:1】";
  const undo = decorateReading(root, new Popover(true))!;
  const a = root.querySelector<HTMLElement>(".bp-ref")!;
  const box = () => d.querySelector(".bp-popover");
  for (const [base, delay, detail] of [
    [0, 100, 2],
    [2000, 350, 1],
  ]) {
    tap(a, base);
    readingClick(a, base + 30);
    const first = box();
    assert.ok(first);
    tap(a, base + delay);
    readingClick(a, base + delay + 30, detail);
    assert.equal(box(), first);
    assert.equal(a.getAttribute("aria-expanded"), "true");
    readingClick(a, base + 1030);
    assert.equal(box(), null);
  }
  readingClick(a, 4000);
  readingClick(a, 4351);
  assert.equal(box(), null);
  undo();
  w.close();
});
test("mobile reading: the host only receives double taps outside the reference", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  root.innerHTML = "【创12:1】<span>正文</span>";
  const undo = decorateReading(root, new Popover(true))!;
  const a = root.querySelector<HTMLElement>(".bp-ref")!;
  const body = root.querySelector<HTMLElement>("span:last-child")!;
  const seen: string[] = [];
  for (const name of ["touchstart", "touchend", "dblclick"])
    root.addEventListener(name, (e) => seen.push(e.type));
  const double = (el: HTMLElement) =>
    el.dispatchEvent(
      new w.MouseEvent("dblclick", { bubbles: true, cancelable: true }),
    );
  assert.equal(tap(a, 0), false);
  readingClick(a, 30);
  const first = d.querySelector(".bp-mobile");
  assert.equal(tap(a, 100), true);
  readingClick(a, 130, 2);
  assert.equal(double(a), false);
  assert.deepEqual(seen, []);
  assert.ok(first && first.isConnected);
  tap(body, 500);
  assert.equal(double(body), true);
  assert.deepEqual(seen, ["touchstart", "touchend", "dblclick"]);
  undo();
  assert.equal(double(a), true);
  w.close();
});
test("mobile reading: a rendered fragment mounted inside Live Preview cannot open on click", () => {
  const w = page(),
    d = w.document,
    editor = d.querySelector("main")!;
  editor.className = "cm-editor";
  const fragment = d.createElement("div");
  fragment.textContent = "【创12:1】";
  const undo = decorateReading(fragment, new Popover(true))!;
  editor.append(fragment);
  const a = fragment.querySelector<HTMLElement>(".bp-ref")!;
  readingClick(a, 10);
  assert.equal(d.querySelector(".bp-popover"), null);
  undo();
  w.close();
});
test("mobile reading: independent anchors, explicit close, keyboard and pointer input", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  root.textContent = "【创12:1】【创12:1】";
  const undo = decorateReading(root, new Popover(true))!;
  const [a, b] = root.querySelectorAll<HTMLElement>(".bp-ref");
  const box = () => d.querySelector(".bp-popover");
  readingClick(a, 100);
  readingClick(b, 150);
  assert.equal(b.getAttribute("aria-expanded"), "true");
  readingClick(a, 200);
  assert.equal(a.getAttribute("aria-expanded"), "true");
  box()!.querySelector<HTMLButtonElement>(".bp-close")!.click();
  readingClick(a, 250);
  assert.ok(box());
  a.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter" }));
  assert.equal(box(), null);
  readingClick(a, 300);
  const pointer = new w.Event("pointerdown", { bubbles: true });
  Object.defineProperty(pointer, "pointerType", { value: "mouse" });
  a.dispatchEvent(pointer);
  readingClick(a, 350);
  assert.equal(box(), null);
  undo();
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

test("CUV text and punctuation, annotations, merged rows, and exact paste-back", () => {
  const all = lookup(ref("创1:1-5")).rows;
  assert.equal(all[0].text, "起初，神创造天地。");
  assert.equal(all[2].text, "神说：要有光，就有了光。");
  assert.equal(
    formatCopy("GEN", [all[0], all[2]], "verse"),
    "【创1:1】 起初，神创造天地。\n【创1:3】 神说：要有光，就有了光。",
  );
  assert.equal(
    formatCopy("GEN", [all[0], all[2]], "passage"),
    "【创1:1,3】\n起初，神创造天地。\n神说：要有光，就有了光。",
  );
  assert.equal(labels("约7:53-8:1").length, 1);
  assert.deepEqual(labels("约7:53"), ["7:53–8:1"]);
  assert.deepEqual(labels("约8:1"), labels("约7:53"));
  assert.doesNotMatch(lookup(ref("太18:10")).rows[0].text, /有古卷/);
  assert.equal(ref("太18:11"), null);
  assert.equal(ref("启12:18"), null);
  for (const [source, expected] of [
    ["创世记 1：1", "【创1:1】"],
    ["约翰一书1:9", "【约壹1:9】"],
    ["路1:2", "【路1:1-2】"],
    ["创11:32-12:2", "【创11:32-12:2】"],
    ["创1:1-2,2,4", "【创1:1-2,4】"],
    ["创1:5,2,3", "【创1:5,2-3】"],
    ["约7:52-8:2", "【约7:52-8:2】"],
    ["约5:3-5", "【约5:3,5】"],
    ["诗8:7", "【诗8:6-8】"],
  ]) {
    const passage = ref(source),
      rows = lookup(passage).rows;
    for (const format of ["verse", "passage"] as const) {
      const pasted = formatCopy(passage.book, rows, format);
      if (format === "passage") assert.ok(pasted.startsWith(expected), pasted);
      assert.deepEqual(
        [...references(pasted)].flatMap((hit) => lookup(hit.ref).rows),
        rows,
      );
      assert.doesNotMatch(pasted, /新标点|并于上节/);
    }
  }
});

test("pin swap preserves both selections, scrolling and independent copy, third reference replaces only temporary", async () => {
  const w = page(),
    d = w.document,
    main = d.querySelector("main")!;
  let format: "verse" | "passage" = "verse",
    copied = "";
  Object.defineProperty(w.navigator, "clipboard", {
    value: {
      writeText: (s: string) => {
        copied = s;
      },
    },
  });
  const pop = new Popover(false, () => format);
  main.textContent = "【创1:1-5】【来11:8】【约3:16】";
  const cleanup = decorateReading(main, pop)!;
  const [gen, heb, john] = main.querySelectorAll(".bp-ref");
  const dialogs = () => d.querySelectorAll(".bp-popover");
  const press = (el: HTMLElement) => {
    el.dispatchEvent(new w.Event("pointerdown", { bubbles: true }));
    el.click();
  };
  press(gen);
  const a = dialogs()[0],
    rows = a.querySelectorAll("p");
  press(rows[2]);
  press(rows[0]);
  assert.equal(a.querySelector(".bp-copy").textContent, "复制所选（2）");
  press(a.querySelector(".bp-pin"));
  a.querySelector(".bp-body").scrollTop = 42;
  press(gen);
  main.dispatchEvent(new w.Event("scroll"));
  assert.ok(a.isConnected);
  press(heb);
  const b = dialogs()[1];
  press(b.querySelector("p"));
  press(b.querySelector(".bp-copy"));
  assert.match(copied, /^【来11:8】 /);
  press(a.querySelector(".bp-copy"));
  assert.equal(
    copied,
    "【创1:1】 起初，神创造天地。\n【创1:3】 神说：要有光，就有了光。",
  );
  format = "passage";
  press(b.querySelector(".bp-pin"));
  assert.equal(dialogs().length, 2);
  assert.equal(
    a.querySelector(".bp-pin").getAttribute("aria-pressed"),
    "false",
  );
  assert.equal(b.querySelector(".bp-pin").getAttribute("aria-pressed"), "true");
  assert.equal(a.querySelector(".bp-body").scrollTop, 42);
  press(a.querySelector(".bp-copy"));
  assert.ok(copied.startsWith("【创1:1,3】\n"));
  press(rows[0]);
  rows[2].dispatchEvent(new w.KeyboardEvent("keydown", { key: " " }));
  assert.equal(a.querySelector(".bp-copy").textContent, "复制全部");
  press(john);
  assert.equal(dialogs().length, 2);
  assert.ok(!a.isConnected && b.isConnected);
  assert.equal(b.querySelector("p").getAttribute("aria-checked"), "true");
  assert.equal(
    dialogs()[1].querySelector("strong").textContent,
    "约翰福音 3:16",
  );
  d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
  assert.equal(dialogs().length, 1);
  assert.ok(b.isConnected);
  d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
  assert.equal(dialogs().length, 0);
  press(gen);
  assert.equal(
    dialogs()[0].querySelector(".bp-pin").getAttribute("aria-pressed"),
    "false",
  );
  cleanup();
  w.close();
});

test("drag selection remains native, clipboard rejection, unpin and reading view recycling", async () => {
  const w = page(),
    d = w.document,
    main = d.querySelector("main")!;
  const pop = new Popover();
  main.textContent = "【诗119:1-176】";
  const cleanup = decorateReading(main, pop)!;
  main.querySelector(".bp-ref").click();
  const box = d.querySelector(".bp-popover"),
    p = box.querySelector("p");
  const range = d.createRange();
  range.selectNodeContents(p);
  d.getSelection().addRange(range);
  p.click();
  assert.equal(p.getAttribute("aria-checked"), "false");
  d.getSelection().removeAllRanges();
  box.querySelector(".bp-copy").click();
  await Promise.resolve();
  assert.equal(box.querySelector(".bp-copy").textContent, "请手动复制");
  box.querySelector(".bp-pin").click();
  cleanup();
  assert.ok(box.isConnected);
  box.querySelector(".bp-pin").click();
  assert.ok(box.isConnected);
  main.dispatchEvent(new w.Event("scroll"));
  assert.ok(!box.isConnected);
  w.close();
});

test("CodeMirror pin survives a deleted reference, editing and scroll, but not editor destruction", () => {
  const w = page(),
    d = w.document,
    main = d.querySelector("main")!;
  const pop = new Popover(),
    { extension, command } = editorSupport(pop);
  const v = new EditorView({
    parent: main,
    doc: "【创1:1-5】和【来11:8】",
    extensions: [editorInfoField, editorLivePreviewField, extension],
  });
  command(false, fakeEditor);
  const pinned = d.querySelector(".bp-popover");
  pinned.querySelector(".bp-pin").click();
  pinned.querySelector("p").click();
  v.dispatch({
    changes: {
      from: 0,
      to: v.state.doc.toString().indexOf("【来"),
      insert: "中文输入",
    },
  });
  v.scrollDOM.dispatchEvent(new w.Event("scroll"));
  assert.ok(pinned.isConnected);
  v.dispatch({ selection: { anchor: 4 } });
  assert.ok(command(false, fakeEditor));
  assert.equal(d.querySelectorAll(".bp-popover").length, 2);
  v.dispatch({ changes: { from: 0, insert: "继续编辑" } });
  assert.equal(d.querySelectorAll(".bp-popover").length, 1);
  assert.equal(pinned.querySelector("p").getAttribute("aria-checked"), "true");
  v.destroy();
  assert.equal(d.querySelectorAll(".bp-popover").length, 0);
  w.close();
});

test("two long panels stack on narrow screens and stay inside the resized viewport", () => {
  const w = page(),
    d = w.document,
    main = d.querySelector("main")!,
    pop = new Popover();
  main.textContent = "【诗119:1-176】【创1:1-31】";
  const cleanup = decorateReading(main, pop)!;
  const [a, b] = main.querySelectorAll(".bp-ref");
  Object.defineProperties(w.HTMLElement.prototype, {
    offsetWidth: {
      get() {
        return parseFloat(this.style.width) || Math.min(430, w.innerWidth - 20);
      },
    },
    offsetHeight: {
      get() {
        return parseFloat(this.style.maxHeight) || 0;
      },
    },
  });
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.classList.contains("bp-ref"))
      return new w.DOMRect(50, 130, 90, 18);
    return new w.DOMRect(
      parseFloat(this.style.left) || 0,
      parseFloat(this.style.top) || 0,
      this.offsetWidth,
      this.offsetHeight,
    );
  };
  w.innerWidth = 450;
  w.innerHeight = 600;
  a.click();
  d.querySelector(".bp-pin").click();
  b.click();
  for (const [width, height] of [
    [450, 600],
    [360, 420],
    [1200, 700],
  ]) {
    w.innerWidth = width;
    w.innerHeight = height;
    w.dispatchEvent(new w.Event("resize"));
    const [left, right] = [...d.querySelectorAll(".bp-popover")].map((p) =>
      p.getBoundingClientRect(),
    );
    assert.ok(
      left.right <= right.left ||
        right.right <= left.left ||
        left.bottom <= right.top ||
        right.bottom <= left.top,
    );
    for (const r of [left, right])
      assert.ok(r.x >= 0 && r.y >= 0 && r.right <= width && r.bottom <= height);
  }
  pop.close();
  cleanup();
  w.close();
});

test("mobile comparison: double tap, swap, replace, Escape and close never reopen the keyboard", () => {
  const { w, doc, view, refs, close } = mobileEditor();
  const open = (index: number, at: number) => {
    tap(refs()[index], at);
    view.focus();
    assert.equal(tap(refs()[index], at + 120), true);
    assert.equal(view.hasFocus, false);
  };
  open(0, 1000);
  const first = doc.querySelector(".bp-popover")!;
  first.querySelector("p")!.click();
  first.querySelector<HTMLButtonElement>(".bp-pin")!.click();
  open(1, 1800);
  const second = doc.querySelector(".bp-popover:not(.bp-pinned)")!;
  second.querySelector<HTMLButtonElement>(".bp-pin")!.click();
  assert.equal(first.querySelector("p")!.getAttribute("aria-checked"), "true");
  assert.ok(second.classList.contains("bp-pinned"));
  open(2, 2500);
  assert.ok(!first.isConnected && second.isConnected);
  assert.equal(doc.querySelectorAll(".bp-popover").length, 2);
  doc.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
  assert.equal(doc.querySelectorAll(".bp-popover").length, 1);
  assert.equal(view.hasFocus, false);
  second.querySelector<HTMLButtonElement>(".bp-close")!.click();
  assert.equal(doc.querySelectorAll(".bp-popover").length, 0);
  assert.equal(view.hasFocus, false);
  close();
});

test("mobile sheets: keep selected CUV text and order through pin exchange, keyboard resize and split view", () => {
  const w = page(),
    d = w.document,
    pane = d.querySelector("main")!;
  pane.className = "workspace-leaf-content";
  let width = 390;
  pane.getBoundingClientRect = () => new w.DOMRect(40, 20, width, 710);
  const vp = Object.assign(new w.EventTarget(), {
    offsetLeft: 15,
    offsetTop: 15,
    width: 900,
    height: 510,
  });
  Object.defineProperty(w, "visualViewport", { value: vp });
  Object.defineProperty(w.HTMLElement.prototype, "offsetHeight", {
    get() {
      return Math.min(parseFloat(this.style.maxHeight) || 200, 200);
    },
  });
  let copied = "";
  Object.defineProperty(w.navigator, "clipboard", {
    value: {
      writeText: (s: string) => {
        copied = s;
      },
    },
  });
  pane.textContent = "【创1:1-5】【来11:8】";
  const popup = new Popover(true, () => "passage");
  const undo = decorateReading(pane, popup)!;
  const [a, b] = pane.querySelectorAll<HTMLElement>(".bp-ref");
  a.click();
  const first = d.querySelector<HTMLElement>(".bp-sheet")!;
  first.querySelectorAll("p")[2].click();
  first.querySelectorAll("p")[0].click();
  first.querySelector<HTMLButtonElement>(".bp-pin")!.click();
  b.click();
  const second = d.querySelector<HTMLElement>(".bp-upper")!;
  const top = () => [first.style.top, second.style.top];
  const before = top();
  second.querySelector<HTMLButtonElement>(".bp-pin")!.click();
  pane.dispatchEvent(new w.Event("scroll"));
  assert.deepEqual(top(), before);
  vp.height = 325;
  vp.dispatchEvent(new w.Event("resize"));
  assert.equal(parseFloat(first.style.top) + first.offsetHeight, 340);
  assert.ok(parseFloat(second.style.top) >= 20);
  assert.ok(
    parseFloat(second.style.top) + second.offsetHeight <=
      parseFloat(first.style.top),
  );
  assert.equal(second.style.left, "40px");
  width = 670;
  w.dispatchEvent(new w.Event("resize"));
  assert.equal(d.querySelectorAll(".bp-sheet").length, 0);
  width = 390;
  w.dispatchEvent(new w.Event("resize"));
  assert.equal(d.querySelectorAll(".bp-sheet").length, 2);
  assert.ok(second.classList.contains("bp-upper"));
  first.querySelector<HTMLButtonElement>(".bp-copy")!.click();
  assert.equal(
    copied,
    "【创1:1,3】\n起初，神创造天地。\n神说：要有光，就有了光。",
  );
  first.querySelector<HTMLButtonElement>(".bp-close")!.click();
  assert.ok(!second.classList.contains("bp-upper"));
  assert.equal(parseFloat(second.style.top) + second.offsetHeight, 340);
  width = 0;
  w.dispatchEvent(new w.Event("resize"));
  assert.equal(d.querySelectorAll(".bp-popover").length, 0);
  undo();
  w.close();
});

test("05–08 reading: occurrence order, scoped selection, transfer, retry and cleanup", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  root.innerHTML = "<p>比较【创1:1-3】和【来11:8】。</p><p>再看【创1:1-3】</p>";
  const before = root.innerHTML;
  const pop = new Popover(false, () => "passage");
  const cleanup = decorateReading(root, pop, (_, show) => show("inline"))!;
  const [a, b, c] = root.querySelectorAll(".bp-ref");
  const boxes = () => root.querySelectorAll(".bp-inline");
  const title = (el: Element) => el.querySelector("strong")!.textContent;
  let copied = "";
  Object.defineProperty(w.navigator, "clipboard", {
    value: { writeText: (s: string) => (copied = s) },
  });
  b.click();
  c.click();
  a.click();
  assert.deepEqual([...boxes()].map(title), [
    "创世记 1:1-3",
    "希伯来书 11:8",
    "创世记 1:1-3",
  ]);
  assert.equal(root.children[3].tagName, "P");
  assert.equal(d.querySelector(".bp-popover"), null);
  const [first, second, third] = boxes();
  third.querySelector("p").click();
  first.querySelectorAll("p")[2].click();
  first.querySelector("p").click();
  first.querySelector(".bp-copy").click();
  assert.equal(
    copied,
    "【创1:1,3】\n起初，神创造天地。\n神说：要有光，就有了光。",
  );
  const append = d.body.append;
  d.body.append = () => {
    throw new Error("simulated window failure");
  };
  first.querySelector(".bp-pin").click();
  assert.equal(boxes().length, 3);
  assert.equal(first.querySelectorAll('[aria-checked="true"]').length, 2);
  d.body.append = append;
  first.querySelector(".bp-body").scrollTop = 127;
  first.querySelector(".bp-pin").click();
  const pinned = d.querySelector(".bp-pinned")!;
  assert.equal(pinned.querySelectorAll('[aria-checked="true"]').length, 2);
  assert.equal(pinned.querySelector(".bp-body").scrollTop, 127);
  assert.equal(boxes().length, 2);
  assert.equal(boxes()[0], second);
  pinned.querySelector(".bp-close").click();
  assert.equal(boxes().length, 2);
  a.click();
  a.click();
  assert.equal(boxes().length, 2);
  assert.equal(third.querySelectorAll('[aria-checked="true"]').length, 1);
  second.querySelector(".bp-close").click();
  assert.equal(boxes().length, 1);
  cleanup();
  assert.equal(root.innerHTML, before);
  w.close();
});

test("04–08 editor: paragraph widgets map edits, stay independent, pin and clear without writing", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  const pop = new Popover();
  const { extension, command, collapse } = editorSupport(pop, (_, show) =>
    show("inline"),
  );
  const doc = "【创1:1】和【来11:8】\n同段下一行\n\n【创1:1】";
  const view = new EditorView({
    parent: root,
    doc,
    extensions: [
      markdown(),
      editorInfoField,
      editorLivePreviewField,
      extension,
    ],
  });
  const boxes = () => root.querySelectorAll(".bp-inline");
  const open = (pos: number) => {
    view.dispatch({ selection: { anchor: pos } });
    assert.ok(command(false, fakeEditor));
  };
  open(doc.indexOf("来"));
  open(0);
  open(doc.lastIndexOf("创"));
  assert.equal(view.state.doc.toString(), doc);
  assert.equal(boxes().length, 3);
  assert.equal(boxes()[0].previousElementSibling.textContent, "同段下一行");
  assert.deepEqual(
    [...boxes()].map((box) => box.querySelector("strong").textContent),
    ["创世记 1:1", "希伯来书 11:8", "创世记 1:1"],
  );
  boxes()[2].querySelector("p").click();
  view.dispatch({ changes: { from: 0, insert: "加入" } });
  assert.equal(boxes().length, 3);
  view.dispatch({ changes: { from: 0, to: 2, insert: "" } });
  open(0);
  assert.equal(boxes().length, 2);
  assert.equal(
    boxes()[1].querySelector("p").getAttribute("aria-checked"),
    "true",
  );
  boxes()[1].querySelector(".bp-pin").click();
  assert.equal(boxes().length, 1);
  assert.equal(d.querySelectorAll(".bp-pinned [aria-checked=true]").length, 1);
  collapse(root);
  assert.equal(boxes().length, 0);
  assert.equal(view.state.doc.toString(), doc);
  assert.ok(d.querySelector(".bp-pinned"));
  view.destroy();
  assert.equal(d.querySelector(".bp-pinned"), null);
  w.close();
});

test("09 transfer at capacity keeps the previous pin, then Esc closes in order", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  root.innerHTML = "<p>【创12:1】【来11:8】【约3:16】</p>";
  const pop = new Popover();
  decorateReading(root, pop, (_, show) => show("inline"));
  const anchors = root.querySelectorAll(".bp-ref");
  anchors[2].click();
  pop.show(anchors[0], ref("创12:1"));
  d.querySelector(".bp-popover .bp-pin")!.click();
  pop.show(anchors[1], ref("来11:8"));
  const button = root.querySelector(".bp-inline .bp-pin");
  const originalRect = anchors[2].getBoundingClientRect;
  anchors[2].getBoundingClientRect = () => {
    throw new Error("layout failed");
  };
  button.click();
  assert.equal(d.querySelectorAll(".bp-popover").length, 2);
  assert.ok(root.querySelector(".bp-inline"));
  assert.equal(d.querySelector(".bp-pinned strong").textContent, "创世记 12:1");
  anchors[2].getBoundingClientRect = originalRect;
  button.dispatchEvent(new w.Event("pointerdown", { bubbles: true }));
  button.click();
  const titles = () =>
    [...d.querySelectorAll(".bp-popover strong")].map((el) => el.textContent);
  assert.deepEqual(titles(), ["创世记 12:1", "约翰福音 3:16"]);
  assert.equal(
    d.querySelector(".bp-pinned strong").textContent,
    "约翰福音 3:16",
  );
  assert.ok(!root.querySelector(".bp-inline"));
  const esc = () =>
    d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
  esc();
  assert.deepEqual(titles(), ["约翰福音 3:16"]);
  esc();
  assert.deepEqual(titles(), []);
  w.close();
});

async function loadPlugin(local = new Map(), data = { saved: null as any }) {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  const plugin = new BiblePeek();
  const app = {
    loadLocalStorage: (key: string) => local.get(key) ?? null,
    saveLocalStorage: (key: string, value: unknown) => local.set(key, value),
    workspace: new TestWorkspace(root),
  };
  Object.assign(plugin, {
    app,
    loadData: async () => data.saved,
    saveData: async (v: unknown) => {
      data.saved = v;
    },
  });
  await plugin.onload();
  root.innerHTML = "<p>【创1:1-3】【来11:8】</p>";
  plugin.process(root, { addChild() {} });
  const refs = () => root.querySelectorAll(".bp-ref");
  const close = () => {
    plugin.unload();
    w.close();
  };
  return {
    w,
    d,
    root,
    plugin,
    refs,
    close,
    local,
    data,
    workspace: app.workspace,
  };
}

test("11a–f install evidence, no startup prompt, both choices persist across restart", async () => {
  assert.deepEqual(initialDisplay(null, "new"), recommended);
  assert.deepEqual(initialDisplay(null, "upgrade"), classic);
  assert.equal(initialDisplay(null, "unknown"), undefined);
  const custom = { reading: "popup", editor: "inline" };
  assert.deepEqual(initialDisplay(custom, "upgrade"), custom);
  for (const [index, expected] of [recommended, classic].entries()) {
    const first = await loadPlugin();
    assert.equal(first.d.querySelector("dialog"), null);
    first.refs()[0].click();
    first.refs()[1].click();
    assert.equal(first.d.querySelectorAll("dialog").length, 1);
    first.d.querySelectorAll("dialog button")[index].click();
    const selector = index ? ".bp-popover" : ".bp-inline";
    assert.ok(first.d.querySelector(selector));
    assert.deepEqual(first.local.get(displayKey), expected);
    first.close();
    const next = await loadPlugin(first.local, first.data);
    next.refs()[0].click();
    assert.equal(next.d.querySelector("dialog"), null);
    assert.ok(next.d.querySelector(selector));
    next.close();
  }
});

test("10–11 disabled v0.2.3 stays disabled, old format and per-vault preferences survive", async () => {
  const data = { saved: { format: "passage" } };
  const local = new Map([["bible-peek:enabled", false]]);
  const old = await loadPlugin(local, data);
  assert.equal(old.refs().length, 0);
  assert.deepEqual(local.get(displayKey), classic);
  old.plugin.commands.get("toggle-preview").callback();
  old.refs()[0].click();
  assert.ok(old.d.querySelector(".bp-popover"));
  assert.equal(data.saved.format, "passage");
  old.close();
  const other = await loadPlugin();
  other.refs()[0].click();
  assert.ok(other.d.querySelector("dialog"));
  other.d.querySelector("dialog button").click();
  assert.deepEqual(other.local.get(displayKey), recommended);
  other.close();
  assert.deepEqual(local.get(displayKey), classic);
});

test("01–04, 06 settings previews, independent reset, all display combinations, active note only", async () => {
  const { w, d, root, plugin, refs, close, local } = await loadPlugin(
    new Map([[displayKey, recommended]]),
  );
  const other = d.createElement("aside");
  d.body.append(other);
  other.innerHTML = "<p>【创1:1】</p>";
  plugin.process(other, { addChild() {} });
  const settings = plugin.tab;
  settings.display();
  const el = settings.containerEl;
  assert.equal(el.querySelectorAll("details:not([open])").length, 3);
  assert.equal(el.querySelectorAll(".bp-sample").length, 3);
  const [r, b] = el.querySelectorAll("section");
  function change(parent: Element, key: string, value: string | boolean) {
    const input = parent.querySelector('[data-name="' + key + '"] input')!;
    if (typeof value === "boolean") input.checked = value;
    else input.value = value;
    input.dispatchEvent(new w.Event("change"));
  }
  change(r, "粗体", true);
  change(b, "显示节号", false);
  change(b, "字号（px）", "24");
  change(b, "编辑配色与排版", "dark");
  change(b, "斜体", true);
  const css = () => d.head.querySelector("style")!.textContent;
  assert.match(css(), /--bp-ref-weight: bold/);
  assert.match(css(), /--bp-number: none/);
  assert.match(css(), /--bp-size: 24px/);
  assert.match(css(), /theme-dark[^}]*--bp-style: italic/);
  r.querySelector("button").click();
  assert.doesNotMatch(css(), /--bp-ref-weight: bold/);
  assert.match(css(), /--bp-size: 24px/);
  const editor = new EditorView({
    parent: root,
    doc: "【创1:1】",
    extensions: [
      markdown(),
      editorInfoField,
      editorLivePreviewField,
      plugin.extension,
    ],
  });
  for (const reading of ["inline", "popup"])
    for (const mode of ["popup", "inline"]) {
      change(el, "阅读视图", reading);
      change(el, "实时预览", mode);
      assert.deepEqual(local.get(displayKey), { reading, editor: mode });
      refs()[0].click();
      assert.ok(
        d.querySelector(
          reading === "inline" ? "p + .bp-inline" : ".bp-popover",
        ),
      );
      refs()[0].click();
      plugin.commands
        .get("show-at-cursor")
        .editorCheckCallback(false, fakeEditor);
      assert.ok(
        d.querySelector(
          mode === "inline" ? ".cm-content .bp-inline" : ".bp-popover",
        ),
      );
    }
  change(el, "阅读视图", "inline");
  refs()[0].click();
  refs()[1].click();
  assert.equal(root.querySelectorAll(".bp-inline").length, 3);
  other.querySelector(".bp-ref").click();
  plugin.commands.get("collapse-all").checkCallback(false);
  assert.equal(root.querySelectorAll(".bp-inline").length, 0);
  assert.ok(other.querySelector(".bp-inline"));
  editor.destroy();
  plugin.commands.get("toggle-preview").callback();
  assert.ok(!d.querySelector(".bp-inline,.bp-popover,.bp-ref"));
  close();
});

test("10 queued changes preserve external updates, unknown fields and offline reload", async () => {
  let data: any = { format: "verse", extra: 42 };
  let errors = 0;
  const store = new SharedStore(
    {
      loadData: async () => data,
      saveData: async (value) => {
        data = value;
      },
    },
    () => {},
    () => {
      errors++;
    },
  );
  await store.reload();
  data.format = "passage";
  store.edit((v) => {
    v.styles.reference.dark.color = "#112233";
  });
  await store.edit((v) => {
    v.styles.body.light.bold = true;
  });
  assert.equal(store.value.format, "passage");
  assert.equal(data.extra, 42);
  assert.equal(data.styles.reference.dark.color, "#112233");
  data.styles.body.dark.size = 22;
  await store.edit((v) => {
    v.format = "verse";
  });
  await store.reload();
  assert.equal(store.value.styles.body.dark.size, 22);
  assert.equal(store.value.styles.body.light.bold, true);
  assert.equal(store.value.format, "verse");
  assert.equal(errors, 0);
});

test("05, 07, R02 mobile inline: rapid tap, all 176 verses, denied clipboard, independent later tap", async () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  root.innerHTML = "<p>长篇【诗119:1-176】</p><p>后文</p>";
  const cleanup = decorateReading(root, new Popover(true), (_, show) =>
    show("inline"),
  )!;
  const a = root.querySelector(".bp-ref");
  tap(a, 0);
  readingClick(a, 30);
  const box = root.querySelector(".bp-inline");
  tap(a, 120);
  readingClick(a, 150, 2);
  assert.equal(root.querySelector(".bp-inline"), box);
  assert.equal(box.nextElementSibling.textContent, "后文");
  const verses = box.querySelectorAll("p");
  assert.equal(verses.length, 176);
  verses[175].click();
  let text = "";
  Object.defineProperty(w.navigator, "clipboard", {
    value: {
      writeText: async (s: string) => {
        text = s;
        throw new Error("denied");
      },
    },
  });
  const copy = box.querySelector(".bp-copy");
  copy.click();
  await Promise.resolve();
  assert.match(text, /^【诗119:176】 /);
  assert.equal(copy.textContent, "请手动复制");
  const selection = d.getSelection()!;
  selection.selectAllChildren(verses[175]);
  assert.ok(selection.toString().includes("119:176"));
  selection.removeAllRanges();
  readingClick(a, 1600);
  assert.equal(root.querySelector(".bp-inline"), null);
  cleanup();
  w.close();
});

test("R03, 04–06 inline double tap, closing without focus, removal on source mode", () => {
  const w = page(),
    root = w.document.querySelector("main")!;
  const pop = new Popover(true);
  const { extension } = editorSupport(pop, (_, show) => show("inline"));
  const doc = "【创12:1】和【来11:8】";
  const view = new EditorView({
    parent: root,
    doc,
    extensions: [
      markdown(),
      editorInfoField,
      editorLivePreviewField,
      extension,
    ],
  });
  const a = () => root.querySelector(".bp-ref");
  assert.equal(tap(a(), 20), false);
  assert.equal(root.querySelector(".bp-inline"), null);
  view.focus();
  assert.ok(tap(a(), 160));
  assert.equal(view.hasFocus, false);
  root.querySelector(".bp-inline .bp-close").click();
  assert.equal(view.hasFocus, false);
  tap(a(), 800);
  tap(a(), 980);
  assert.ok(root.querySelector(".bp-inline"));
  view.dispatch({
    effects: StateEffect.reconfigure.of([
      markdown(),
      editorInfoField,
      extension,
    ]),
  });
  assert.equal(root.querySelector(".bp-inline,.bp-ref"), null);
  assert.equal(view.state.doc.toString(), doc);
  view.destroy();
  w.close();
});

test("11 pending choice survives restart after toggle, selecting recommendation saves recommended settings once", async () => {
  const first = await loadPlugin();
  first.plugin.commands.get("toggle-preview").callback();
  first.plugin.commands.get("toggle-preview").callback();
  first.close();
  const next = await loadPlugin(first.local);
  next.refs()[0].click();
  assert.ok(next.d.querySelector("dialog"));
  next.d.querySelector("dialog button").click();
  next.refs()[0].click();
  next.refs()[1].click();
  assert.equal(next.d.querySelector("dialog"), null);
  assert.deepEqual(next.local.get(displayKey), recommended);
  next.close();
});

test("01, 05 editing a lookup into a link drops its widget without changing other occurrences", () => {
  const w = page(),
    root = w.document.querySelector("main")!;
  const { extension, command } = editorSupport(new Popover(), (_, show) =>
    show("inline"),
  );
  const ref = "【创1:1】";
  const view = new EditorView({
    parent: root,
    doc: ref + " " + ref,
    extensions: [
      markdown(),
      editorInfoField,
      editorLivePreviewField,
      extension,
    ],
  });
  command(false, fakeEditor);
  view.dispatch({ selection: { anchor: ref.length + 1 } });
  command(false, fakeEditor);
  assert.equal(root.querySelectorAll(".bp-inline").length, 2);
  view.dispatch({
    changes: [
      { from: 0, insert: "[" },
      { from: ref.length, insert: "](note)" },
    ],
  });
  assert.equal(root.querySelectorAll(".bp-ref").length, 1);
  assert.equal(root.querySelectorAll(".bp-inline").length, 1);
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: "" },
  });
  assert.equal(root.querySelectorAll(".bp-inline").length, 0);
  view.destroy();
  w.close();
});

test("v0.4.0 07-1a/b count readable rows, clamp both book ends, retain missing notices", () => {
  const cases: [string, number, number, string[]][] = [
    ["创12:2", 5, 0, ["11:29", "11:30", "11:31", "11:32", "12:1", "12:2"]],
    ["创1:1", 50, 0, ["1:1"]],
    ["启22:21", 0, 50, ["22:21"]],
    ["约7:52", 0, 3, ["7:52", "7:53–8:1", "8:2", "8:3"]],
    ["约8:2", 2, 0, ["7:52", "7:53–8:1", "8:2"]],
    ["路1:2", 1, 1, ["1:1–2", "1:3"]],
    ["约5:3", 0, 3, ["5:3", "5:5", "5:6", "5:7"]],
  ];
  for (const [s, before, after, expected] of cases) {
    const ctx = new PassageContext(ref(s), before, after);
    assert.deepEqual(ctx.current.rows.map(label), expected, s);
    assert.deepEqual(ctx.current.gaps, s === "约5:3" ? ["5:4"] : []);
  }
});
test("v0.4.0 07-1c normalized intervals do not fill gaps or change original copy order", () => {
  const ctx = new PassageContext(ref("创1:3,10,18"));
  ctx.extend(2, 0);
  ctx.extend(0, 2);
  assert.deepEqual(ctx.current.rows.map(label), labels("创1:1-5,8-12,16-20"));
  ctx.extend(2, 2);
  assert.deepEqual(ctx.current.rows.map(label), labels("创1:1-22"));
  const reordered = new PassageContext(ref("创1:5,1-3"), 2, 2);
  assert.deepEqual(reordered.rows("original").map(label), labels("创1:5,1-3"));
  assert.deepEqual(reordered.rows("loaded").map(label), labels("创1:1-7"));
});
test("v0.4.0 04a/08-1a prepend and reset preserve selection by full verse identity", () => {
  const ctx = new PassageContext(ref("约3:16"));
  ctx.toggle(ctx.current.rows[0]);
  ctx.extend(3, 0);
  assert.deepEqual(ctx.rows("selected").map(label), ["3:16"]);
  const auto = new PassageContext(ref("约3:16"), 2, 2);
  auto.extend(0, 2);
  auto.toggle(auto.current.rows.at(-1)!);
  auto.reset();
  assert.deepEqual(auto.current.rows.map(label), labels("约3:14-18"));
  assert.deepEqual(auto.rows("selected").map(label), ["3:20"]);
  assert.deepEqual([...auto.selected.keys()], ["JHN:3:20-3:20"]);
});

test("v0.4.0 01a/b, 02a, 04a, 08-1a and Ra: independent sessions, prepend, pin, reset, retry", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  const options = readContext();
  const pop = new Popover(false, () => "verse", options);
  let copied = "";
  Object.defineProperty(w.navigator, "clipboard", {
    value: { writeText: (s: string) => (copied = s) },
  });
  root.innerHTML = "<p>【约3:16】【约3:16】</p>";
  const cleanup = decorateReading(root, pop, (_, show) => show("inline"))!;
  const [a, b] = root.querySelectorAll(".bp-ref");
  a.click();
  const first = root.querySelector(".bp-inline");
  const verses = (el: Element) =>
    Array.from(el.querySelectorAll(".bp-body p span"), (v) => v.textContent);
  assert.deepEqual(verses(first), ["3:16"]);
  first.querySelector("p").click();
  first.querySelector(".bp-before").click();
  first.querySelector(".bp-copy").click();
  assert.match(copied, /^【约3:16】 /);
  first.querySelector(".bp-after").click();
  assert.deepEqual(verses(first), labels("约3:13-19"));
  first.querySelector('[aria-checked="true"]').click();
  first.querySelector(".bp-copy").click();
  assert.match(copied, /^【约3:16】 /);
  Object.assign(options, {
    automatic: true,
    before: 2,
    after: 4,
    autoBefore: 0,
    autoAfter: 1,
  });
  b.click();
  let second = root.querySelectorAll(".bp-inline")[1];
  assert.deepEqual(verses(second), labels("约3:16-17"));
  second.querySelector(".bp-before").click();
  second.querySelector(".bp-after").click();
  assert.deepEqual(verses(second), labels("约3:14-21"));
  b.click();
  Object.assign(options, { autoBefore: 2, autoAfter: 2, after: 2 });
  b.click();
  second = root.querySelectorAll(".bp-inline")[1];
  second.querySelector(".bp-after").click();
  second.querySelectorAll("p")[6].click();
  second.querySelector(".bp-locate").click();
  assert.deepEqual(verses(second), labels("约3:14-20"));
  const append = d.body.append;
  d.body.append = () => {
    throw Error("failed");
  };
  second.querySelector(".bp-pin").click();
  assert.ok(second.isConnected);
  d.body.append = append;
  second.querySelector(".bp-pin").click();
  const pinned = d.querySelector(".bp-pinned");
  assert.deepEqual(verses(pinned), labels("约3:14-20"));
  assert.ok(!second.isConnected);
  pinned.querySelector(".bp-reset").click();
  assert.deepEqual(verses(pinned), labels("约3:14-18"));
  assert.equal(pinned.querySelector(".bp-copy").textContent, "复制所选（1）");
  pinned.querySelector(".bp-copy").click();
  assert.match(copied, /^【约3:20】 /);
  assert.deepEqual(verses(first), labels("约3:13-19"));
  options.enabled = false;
  b.click();
  second = root.querySelectorAll(".bp-inline")[1];
  assert.deepEqual(verses(second), ["3:16"]);
  assert.ok(!second.querySelector(".bp-controls"));
  pop.close();
  cleanup();
  w.close();
});

test("v0.4.0 02a/10a: independent quantity bounds and invalid local settings", () => {
  const a = readContext({ before: 1, after: 50, autoBefore: 0, autoAfter: 50 });
  assert.deepEqual(
    [a.before, a.after, a.autoBefore, a.autoAfter],
    [1, 50, 0, 50],
  );
  const b = readContext({
    before: 0,
    after: 51,
    autoBefore: -1,
    autoAfter: 0.8,
  });
  assert.deepEqual(b, readContext());
  assert.ok(b.enabled && !b.automatic);
});
test("v0.4.0 03a/b: emphasis follows only original rows, including merged verses", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  const options = readContext({
    automatic: true,
    autoBefore: 2,
    autoAfter: 2,
    navigation: "locate",
  });
  const pop = new Popover(false, undefined, options);
  root.textContent = "【创1:3,5,7】【约8:1】";
  const cleanup = decorateReading(root, pop)!;
  const refs = root.querySelectorAll(".bp-ref");
  refs[0].click();
  assert.equal(d.querySelectorAll(".bp-extended p").length, 9);
  const originals = () =>
    [...d.querySelectorAll(".bp-original span")].map((s) => s.textContent);
  assert.deepEqual(originals(), ["1:3", "1:5", "1:7"]);
  assert.ok(!d.querySelector(".bp-reset"));
  for (const i of [4, 5]) d.querySelectorAll(".bp-body p")[i].click();
  assert.equal(d.querySelectorAll(".bp-original[aria-checked=true]").length, 1);
  assert.equal(
    d.querySelectorAll("p:not(.bp-original)[aria-checked=true]").length,
    1,
  );
  options.navigation = "reset";
  refs[1].click();
  assert.ok(!d.querySelector(".bp-locate"));
  assert.deepEqual(originals(), ["7:53–8:1"]);
  pop.close();
  cleanup();
  w.close();
});
test("v0.4.0 08-1a/b: copy scope × content × format, saved defaults, failure and selection", async () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  let copied = "",
    denied = false,
    saves = 0;
  Object.defineProperty(w.navigator, "clipboard", {
    value: {
      writeText: async (s: string) => {
        copied = s;
        if (denied) throw Error("denied");
      },
    },
  });
  let format: "verse" | "passage" = "verse";
  const opts = readContext();
  const pop = new Popover(
    false,
    () => format,
    opts,
    () => saves++,
  );
  root.textContent = "【路1:2】";
  const cleanup = decorateReading(root, pop)!;
  root.querySelector(".bp-ref").click();
  const click = (s: string) => d.querySelector(s).click();
  click(".bp-after");
  const rows = d.querySelectorAll(".bp-body p");
  rows[2].click();
  rows[1].click();
  const menu = (scope: string, content: string, action = 0) => {
    click(".bp-more");
    const [a, b] = d.querySelectorAll(".bp-copy-menu select");
    a.value = scope;
    b.value = content;
    d.querySelectorAll(".bp-copy-menu button")[action].click();
    assert.equal(d.querySelector(".bp-copy-menu"), null);
  };
  for (const mode of ["verse", "passage"] as const) {
    format = mode;
    for (const [scope, source, cite] of [
      ["original", "路1:1-2", "【路1:1-2】"],
      ["loaded", "路1:1-5", "【路1:1-5】"],
      ["selected", "路1:3-4", "【路1:3-4】"],
    ]) {
      const expected = lookup(ref(source)).rows;
      menu(scope, "text");
      assert.equal(copied, expected.map((r) => r.text).join("\n"));
      menu(scope, "citation");
      assert.equal(
        copied,
        mode === "passage"
          ? cite
          : expected
              .map((r) => "【路" + label(r).replace("–", "-") + "】")
              .join("\n"),
      );
      menu(scope, "both");
      assert.equal(copied, formatCopy("LUK", expected, mode));
    }
  }
  assert.equal(saves, 0);
  assert.deepEqual(opts.copy, { scope: "original", content: "both" });
  menu("loaded", "citation", 1);
  assert.equal(saves, 1);
  click(".bp-copy");
  assert.equal(copied, "【路1:3-4】");
  rows[1].click();
  rows[2].click();
  click(".bp-copy");
  assert.equal(copied, "【路1:1-5】");
  click(".bp-more");
  const input = d.querySelector(".bp-copy-menu select");
  assert.equal(input.value, "loaded");
  assert.equal(input.querySelector("option[value=selected]").disabled, true);
  input.dispatchEvent(
    new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  assert.ok(
    !d.querySelector(".bp-copy-menu") && d.querySelector(".bp-popover"),
  );
  rows[0].click();
  denied = true;
  menu("selected", "both");
  await Promise.resolve();
  assert.equal(d.querySelector(".bp-copy").textContent, "请手动复制");
  assert.equal(rows[0].getAttribute("aria-checked"), "true");
  pop.close();
  cleanup();
  w.close();
});

test("v0.4.0 02a/03b/10a/Rb: two vault-local stores, shared reload and offline restart", async () => {
  const local = new Map<string, unknown>([[displayKey, classic]]);
  const shared = {
    saved: {
      format: "passage",
      extra: 7,
      styles: {
        body: { light: { numbers: false } },
        reference: { light: { bold: true } },
      },
    },
  };
  const initial = structuredClone(shared.saved);
  const { w, d, plugin, refs, close } = await loadPlugin(local, shared);
  plugin.tab.display();
  const el = plugin.tab.containerEl;
  const input = (key: string, parent = el) =>
    parent.querySelector('[data-name="' + key + '"] input');
  function change(key: string, value: string | boolean, parent = el) {
    const control = input(key, parent);
    if (typeof value === "boolean") control.checked = value;
    else control.value = value;
    control.dispatchEvent(new w.Event("change"));
  }
  change("手动向前（条）", "2");
  change("手动向后（条）", "4");
  assert.equal(input("自动前文（条）"), null);
  change("自动展示上下文", true);
  change("自动前文（条）", "0");
  change("自动后文（条）", "1");
  change("自动展示上下文", false);
  assert.equal(input("自动后文（条）"), null);
  change("自动展示上下文", true);
  assert.equal(input("自动前文（条）").value, "0");
  assert.equal(input("自动后文（条）").value, "1");
  const group = el.querySelector(".bp-emphasis");
  const css = () => d.head.querySelector("style")!.textContent;
  change("编辑突出配色", "dark", group);
  change("上下文不透明度（%）", "46", group);
  assert.match(css(), /theme-dark[^}]*--bp-context-opacity: 0.46/);
  assert.match(css(), /--bp-context-opacity: 0.8;/);
  group.querySelector("button").click();
  assert.doesNotMatch(css(), /--bp-context-opacity: 0.46/);
  assert.match(css(), /--bp-number: none/);
  assert.match(css(), /--bp-ref-weight: bold/);
  change("上下文不透明度（%）", "71", group);
  refs()[0].click();
  assert.equal(d.querySelectorAll(".bp-body p").length, 4);
  d.querySelector(".bp-more").click();
  d.querySelector(".bp-copy-menu select").value = "loaded";
  d.querySelectorAll(".bp-copy-menu button")[1].click();
  assert.deepEqual(shared.saved, initial);
  shared.saved.format = "verse";
  await plugin.onExternalSettingsChange();
  assert.match(css(), /--bp-context-opacity: 0.71/);
  change("复制经文格式", "passage");
  await plugin.onExternalSettingsChange();
  assert.equal(shared.saved.extra, 7);
  assert.equal(shared.saved.format, "passage");
  assert.deepEqual(Object.keys(shared.saved).sort(), [
    "extra",
    "format",
    "styles",
  ]);
  assert.deepEqual(Object.keys(shared.saved.styles).sort(), [
    "body",
    "reference",
  ]);
  const prefs = local.get(contextKey) as ReturnType<typeof readContext>;
  assert.deepEqual(
    [prefs.before, prefs.after, prefs.autoBefore, prefs.autoAfter],
    [2, 4, 0, 1],
  );
  assert.equal(prefs.copy.scope, "loaded");
  close();
  const other = await loadPlugin(new Map([[displayKey, classic]]), shared);
  other.refs()[0].click();
  assert.equal(other.d.querySelectorAll(".bp-panel p").length, 3);
  assert.doesNotMatch(other.d.head.textContent, /--bp-context-opacity: 0.71/);
  other.close();
  const restarted = await loadPlugin(local, shared);
  restarted.refs()[0].click();
  assert.equal(restarted.d.querySelectorAll(".bp-panel p").length, 4);
  assert.match(restarted.d.head.textContent, /--bp-context-opacity: 0.71/);
  assert.equal(restarted.d.querySelector(".bp-copy").textContent, "复制全部");
  restarted.close();
});

test("v0.4.0 01a/04a: partially visible row survives prepend, locate targets the original", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  const pop = new Popover(false, undefined, readContext({ automatic: true }));
  root.textContent = "【约3:16】";
  const cleanup = decorateReading(root, pop, (_, show) => show("inline"))!;
  root.querySelector(".bp-ref").click();
  const body = root.querySelector(".bp-body");
  const heights = [25, 50, 32, 45, 15, 54, 37, 29, 20, 18];
  const original = w.HTMLElement.prototype.getBoundingClientRect;
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.parentElement !== body || !this.dataset.verse)
      return original.call(this);
    const i = Number(this.querySelector("span").textContent.split(":")[1]) - 10;
    const start =
      Number(body.firstChild.querySelector("span").textContent.split(":")[1]) -
      10;
    const top =
      heights.slice(start, i).reduce((sum, h) => sum + h, 0) - body.scrollTop;
    return new w.DOMRect(0, top, 200, heights[i]);
  };
  body.scrollTop = 50;
  const y = (v: number) =>
    body
      .querySelector('[data-verse="JHN:3:' + v + "-3:" + v + '"]')
      .getBoundingClientRect().top;
  assert.equal(y(14), -5);
  root.querySelector(".bp-before").click();
  assert.equal(y(14), -5);
  root.querySelector(".bp-locate").click();
  assert.equal(y(16), 0);
  assert.equal(body.querySelectorAll("p").length, 10);
  cleanup();
  w.close();
});

test("v0.4.0 Ra/Rb: editor occurrences survive mapped changes without writing or sharing state", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  const popup = new Popover(
    false,
    undefined,
    readContext({ automatic: true, autoBefore: 1, autoAfter: 1 }),
  );
  const { extension, command, collapse } = editorSupport(popup, (_, show) =>
    show("inline"),
  );
  const doc = "【约3:16】\n\n【约3:16】";
  const view = new EditorView({
    parent: root,
    doc,
    extensions: [
      markdown(),
      editorInfoField,
      editorLivePreviewField,
      extension,
    ],
  });
  for (const pos of [0, doc.lastIndexOf("【")]) {
    view.dispatch({ selection: { anchor: pos } });
    assert.ok(command(false, fakeEditor));
  }
  const [first, second] = root.querySelectorAll(".bp-inline");
  first.querySelector(".bp-original").click();
  first.querySelector(".bp-before").click();
  assert.equal(first.querySelectorAll("p").length, 6);
  assert.equal(second.querySelectorAll("p").length, 3);
  assert.equal(second.querySelectorAll('[aria-checked="true"]').length, 0);
  assert.equal(view.state.doc.toString(), doc);
  view.dispatch({ changes: { from: 0, insert: "甲" } });
  assert.equal(
    first.querySelector('[aria-checked="true"] span').textContent,
    "3:16",
  );
  view.dispatch({ changes: { from: 0, to: 1, insert: "" } });
  first.querySelector(".bp-pin").click();
  assert.equal(d.querySelectorAll(".bp-pinned p").length, 6);
  assert.equal(
    d.querySelector('.bp-pinned [aria-checked="true"] span').textContent,
    "3:16",
  );
  collapse(root);
  assert.ok(!root.querySelector(".bp-inline") && d.querySelector(".bp-pinned"));
  assert.equal(view.state.doc.toString(), doc);
  view.destroy();
  assert.ok(!d.querySelector(".bp-panel"));
  w.close();
});

test("v0.4.0 07-1/08-1: original order, merge boundaries and loaded scope after reset", () => {
  const c = new PassageContext(ref("创1:5,1-3"));
  c.extend(2, 2);
  assert.equal(
    formatCopy(c.ref.book, c.rows("original"), "passage", "citation"),
    "【创1:5,1-3】",
  );
  assert.equal(
    formatCopy(c.ref.book, c.rows("loaded"), "passage", "citation"),
    "【创1:1-7】",
  );
  const j = new PassageContext(ref("约7:53,8:1"));
  j.extend(1, 1);
  for (const row of j.current.rows.slice().reverse()) j.toggle(row);
  j.reset();
  assert.equal(
    formatCopy(j.ref.book, j.rows("loaded"), "passage", "citation"),
    "【约7:53-8:1】",
  );
  assert.equal(
    formatCopy(j.ref.book, j.rows("selected"), "passage", "citation"),
    "【约7:52-8:2】",
  );
  j.extend(1, 1);
  assert.ok(j.current.rows.every((row) => j.selected.has(j.key(row))));
});

test("v0.4.0 01b: short inline prepend compensates note scroll without closing a separate window", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  root.className = "markdown-preview-view";
  root.textContent = "【约3:16】";
  const popup = new Popover();
  const cleanup = decorateReading(root, popup, (_, show) => show("inline"))!;
  root.querySelector(".bp-ref").click();
  const anchor = d.createElement("span");
  d.body.append(anchor);
  popup.show(anchor, ref("来11:8"));
  const body = root.querySelector(".bp-body");
  Object.defineProperty(body, "scrollTop", { get: () => 0, set: () => {} });
  const original = w.HTMLElement.prototype.getBoundingClientRect;
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.parentElement !== body) return original.call(this);
    const index = Array.from(body.children).indexOf(this);
    return new w.DOMRect(0, 30 * index - root.scrollTop, 200, 30);
  };
  root.querySelector(".bp-before").click();
  assert.equal(root.scrollTop, 90);
  root.dispatchEvent(new w.Event("scroll"));
  assert.ok(d.querySelector(".bp-popover"));
  root.scrollTop += 5;
  root.dispatchEvent(new w.Event("scroll"));
  assert.ok(!d.querySelector(".bp-popover"));
  cleanup();
  w.close();
});

test("v0.4.1 05a/b, 05-1a: longest aliases, chapter numbers, single-chapter books and invalid groups", () => {
  for (const [source, expected] of [
    ["创12", [12]],
    ["创世记第1章", [1]],
    ["创世记第一章", [1]],
    ["诗篇第二十三篇", [23]],
    ["诗篇第一百五十篇", [150]],
    ["创1-3", [1, 2, 3]],
    ["创世记1-3章", [1, 2, 3]],
    ["诗篇1-5篇", [1, 2, 3, 4, 5]],
    ["创1、3、5章", [1, 3, 5]],
    ["创 1—3, 5，7～9", [1, 2, 3, 5, 7, 8, 9]],
    ["创3,1,3,5,1-3", [3, 1, 5, 2]],
    ["约第三章", [3]],
    ["约翰福音第三章", [3]],
  ] as const) {
    const r = ref(source);
    assert.equal(r.kind, "chapters", source);
    assert.deepEqual(r.chapters, expected, source);
  }
  for (const [i, n] of [..."一二三"].entries()) {
    assert.equal(ref("约" + n).kind, "book");
    assert.equal(ref("约" + n).book, i + 1 + "JN");
    assert.equal(ref("约" + n + "1").book, i + 1 + "JN");
    assert.equal(ref("约" + (i + 1)).book, "JHN");
    assert.equal(ref("约" + (i + 1)).kind, "chapters");
  }
  for (const name of ["俄", "门", "约二", "约三", "犹"]) {
    assert.equal(ref(name).kind, "book");
    const single = new PassageContext(ref(name + "1"));
    assert.ok(single.current.rows.length > 3);
    assert.equal(single.neighbor(1), undefined);
    assert.equal(single.neighbor(-1), undefined);
    assert.equal(ref(name + "3"), null);
    assert.deepEqual(labels(name + "1:3"), ["1:3"]);
  }
  for (const s of [
    "创十二",
    "创51",
    "创3-1",
    "创12:",
    "创0",
    "创1 2",
    "创1-3,51",
    "创1,",
    "创1-",
    "创1,2:3",
    "创12：",
    "诗151",
    "创1\n章",
    "创50:25-出1:3",
    "创50-出2",
    "创12:1；来11:8",
  ])
    assert.deepEqual([...references("【" + s + "】")], [], s);
  assert.deepEqual(labels("创1:1,3,5"), ["1:1", "1:3", "1:5"]);
  for (const [id, book] of Object.entries(books)) {
    for (const name of [book.name, ...book.short]) {
      assert.equal(ref(name).book, id);
      assert.equal(ref(name).kind, "book");
    }
    for (let n = 1; n <= book.lengths.length; n++) {
      const ctx = new PassageContext(ref(book.name + n));
      assert.equal(ctx.chapter, n);
      assert.ok(ctx.current.rows.length);
      assert.deepEqual(
        lookup(parse(copyText(ctx, "chapter", "passage", "citation"))!).rows,
        ctx.current.rows,
      );
    }
  }
});

test("v0.4.1 05a, 07-2a, Ra: reading and Live Preview mark the same groups, exclude links, code and source", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  const good = [
    "创12",
    "创世记第一章",
    "诗篇第二十三篇",
    "创1-3,5",
    "创1:1,3",
    "约一",
    "约二",
    "约三",
    "约1",
    "约2",
    "约3",
    "犹",
    "犹1",
    "犹1:3",
    "创50:25-26",
    "出1:1-3",
  ].map((s) => "【" + s + "】");
  const doc =
    good.join("") +
    " 创12 【创12:】【创十二】【创51】【犹3】【创50-出2】【创50:25-出1:3】【创12:1；来11:8】";
  const pop = new Popover();
  root.innerHTML =
    "<p>" +
    doc +
    "</p><code>【创1】</code><a>【诗篇】</a><div class='metadata-container'>【约三】</div>";
  const cleanup = decorateReading(root, pop, (_, show) => show("inline"))!;
  const marked = () =>
    Array.from(root.querySelectorAll(".bp-ref"), (el) => el.textContent);
  assert.deepEqual(marked(), good);
  const refs = root.querySelectorAll(".bp-ref");
  refs[refs.length - 2].click();
  refs[refs.length - 1].click();
  assert.deepEqual(
    [...root.querySelectorAll(".bp-inline strong")].map((el) => el.textContent),
    ["创世记 50:25-26", "出埃及记 1:1-3"],
  );
  cleanup();
  root.replaceChildren();
  for (const live of [true, false]) {
    const support = editorSupport(pop);
    const view = new EditorView({
      parent: root,
      doc: doc + "\n\x60【创12】\x60 [【诗篇】](url) [[a|【约三】]]",
      extensions: [
        markdown(),
        editorInfoField,
        ...(live ? [editorLivePreviewField] : []),
        support.extension,
      ],
    });
    assert.deepEqual(marked(), live ? good : []);
    if (live) {
      assert.ok(support.command(false, fakeEditor));
      assert.equal(
        d.querySelector(".bp-panel strong").textContent,
        "创世记 第12章",
      );
      d.querySelector(".bp-next-chapter").click();
      assert.equal(
        d.querySelector(".bp-panel strong").textContent,
        "创世记 第13章",
      );
    }
    view.destroy();
  }
  w.close();
});

test("v0.4.1 06-1a: chooser handles bare locations, chapter and verse selection, composition and cancel", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  root.textContent = "【诗篇】 创12";
  const pop = new Popover();
  const cleanup = decorateReading(root, pop)!;
  root.querySelector(".bp-ref").click();
  const q = (s: string) => d.querySelector(s);
  const count = (s: string) => d.querySelectorAll(s).length;
  const enter = (value: string, isComposing = false) => {
    const el = q(".bp-picker input");
    el.value = value;
    el.dispatchEvent(
      new w.KeyboardEvent("keydown", {
        bubbles: true,
        key: "Enter",
        isComposing,
      }),
    );
  };
  assert.equal(count(".bp-body p"), 0);
  assert.equal(count(".bp-chapters button"), 150);
  assert.ok(q(".bp-copy").disabled);
  enter("创12", true);
  assert.equal(count(".bp-chapters button"), 150);
  enter("创");
  assert.equal(count(".bp-chapters button"), 50);
  enter("创12:");
  assert.ok(q(".bp-picker small").textContent);
  enter("创12");
  assert.equal(count(".bp-body p"), 20);
  q(".bp-title").click();
  enter("创12:3");
  assert.equal(q(".bp-body p span").textContent, "12:3");
  q(".bp-title").click();
  enter("创12:1-5");
  assert.equal(count(".bp-body p"), 5);
  q(".bp-title").click();
  q(".bp-picker input").dispatchEvent(
    new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  assert.equal(count(".bp-body p"), 5);
  assert.equal(count(".bp-picker"), 0);
  q(".bp-title").click();
  enter("【约翰福音】");
  q(".bp-chapters button:nth-child(5)").click();
  const verse = q('[aria-label="经节"]');
  assert.equal(verse.options[4].disabled, true);
  verse.value = "5";
  verse.dispatchEvent(new w.Event("change"));
  q(".bp-go").click();
  assert.equal(q(".bp-title strong").textContent, "约翰福音 5:5");
  q(".bp-return").click();
  assert.equal(count(".bp-chapters button"), 150);
  enter("119");
  assert.equal(count(".bp-body p"), 176);
  assert.equal(q(".bp-body p:last-child span").textContent, "119:176");
  assert.equal(parseLocation("12:3", "GEN")?.raw, "【创世记12:3】");
  pop.close();
  cleanup();
  w.close();
});

test("v0.4.1 06-2a: sequence order and bounds, button-only paging, pin transfer and initial scope", () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  root.textContent = "【创1,3,5】【创12:1】";
  const pop = new Popover(
    true,
    undefined,
    readContext({ automatic: true, autoBefore: 1, autoAfter: 1 }),
  );
  const cleanup = decorateReading(root, pop, (_, show) => show("inline"))!;
  const [a, b] = root.querySelectorAll(".bp-ref");
  a.click();
  b.click();
  const [first, other] = root.querySelectorAll(".bp-inline");
  const step = (box: Element, part: string) =>
    box.querySelector(".bp-" + part).click();
  const title = (box: Element) => box.querySelector("strong").textContent;
  assert.ok(first.querySelector(".bp-prev-chapter").disabled);
  assert.equal(first.querySelectorAll("p").length, 31);
  for (const [btn, ch] of [
    ["next-chapter", 3],
    ["next-chapter", 5],
    ["prev-chapter", 3],
  ] as const) {
    first.querySelector(".bp-body").scrollTop = 123;
    step(first, btn);
    assert.equal(first.querySelector(".bp-body").scrollTop, 0);
    assert.equal(title(first), "创世记 第" + ch + "章");
    if (ch === 5) assert.ok(first.querySelector(".bp-next-chapter").disabled);
  }
  touch(first, "touchstart", 0, 12);
  touch(first, "touchmove", 30, 250);
  touch(first, "touchend", 60, 250);
  assert.equal(title(first), "创世记 第3章");
  step(other, "after");
  other.querySelector("p:last-child").click();
  step(other, "whole");
  assert.equal(other.querySelector(".bp-locate").hidden, false);
  step(other, "locate");
  assert.equal(other.querySelectorAll("p").length, 20);
  step(other, "next-chapter");
  assert.equal(other.querySelector(".bp-locate").hidden, true);
  step(other, "pin");
  const pin = d.querySelector(".bp-pinned");
  assert.equal(title(pin), "创世记 第13章");
  step(pin, "return");
  assert.equal(title(pin), "创世记 12:1");
  assert.deepEqual(
    [...pin.querySelectorAll("p span")].map((el) => el.textContent),
    ["11:32", "12:1", "12:2"],
  );
  assert.equal(pin.querySelector(".bp-copy").textContent, "复制所选（1）");
  assert.equal(title(first), "创世记 第3章");
  step(first, "return");
  assert.equal(title(first), "创世记 第1章");
  pop.close();
  cleanup();
  w.close();
});

test("v0.4.1 08-1a: all 24 copy combinations, reparse the chapter, gaps and single merged row", () => {
  const ctx = new PassageContext(ref("约3:16"));
  ctx.navigate(ref("约3"));
  ctx.toggle(ctx.current.rows[2]);
  for (const scope of ["original", "loaded", "chapter", "selected"] as const) {
    const expected = lookup(
      ref(
        {
          original: "约3:16",
          loaded: "约3",
          chapter: "约3",
          selected: "约3:3",
        }[scope],
      ),
    ).rows;
    for (const fmt of ["verse", "passage"] as const) {
      for (const mode of ["both", "citation", "text"] as const) {
        const s = copyText(ctx, scope, fmt, mode);
        if (mode !== "text") {
          assert.deepEqual(
            [...references(s)].flatMap((hit) => lookup(hit.ref).rows),
            expected,
          );
          if (scope === "chapter" && fmt === "passage")
            assert.equal(s.split("\n")[0], "【约3】");
          if (scope === "original") assert.ok(s.startsWith("【约3:16】"));
        }
        if (mode === "citation")
          assert.equal(s.replace(/【[^】]+】/g, "").trim(), "");
        else
          assert.equal(
            s.replace(/【[^】]+】 ?/g, "").trim(),
            expected.map((r) => r.text).join("\n"),
          );
      }
    }
  }
  ctx.turn(1);
  assert.equal(copyText(ctx, "chapter", "passage", "citation"), "【约4】");
  assert.equal(copyText(ctx, "selected", "passage", "citation"), "【约3:3】");
  ctx.turn(1);
  assert.deepEqual(ctx.current.gaps, ["5:4"]);
  assert.equal(copyText(ctx, "chapter", "passage", "citation"), "【约5】");
  assert.ok(
    !copyText(ctx, "chapter", "verse", "citation").includes("【约5:4】"),
  );
  const order = new PassageContext(ref("约8,7,8"));
  assert.equal(copyText(order, "original", "passage", "citation"), "【约8,7】");
  assert.equal(
    order.rows("original").filter((r) => r.chapter !== r.endChapter).length,
    1,
  );
  ctx.navigate(ref("创1"));
  assert.equal(ctx.selected.size, 0);
  assert.equal(copyText(ctx, "chapter", "passage", "citation"), "【创1】");
  assert.equal(copyText(ctx, "original", "passage", "citation"), "【约3:16】");
  ctx.returnToOrigin();
  assert.equal(copyText(ctx, "selected", "passage", "citation"), "【约3:3】");
});

test("v0.4.1 06-2a, 08-1a, Ra: Live Preview inline navigation and chapter copy without extension controls", async () => {
  const w = page(),
    d = w.document,
    root = d.querySelector("main")!;
  let copied = "";
  Object.defineProperty(w.navigator, "clipboard", {
    value: {
      writeText: async (s: string) => {
        copied = s;
      },
    },
  });
  const pop = new Popover(
    false,
    () => "passage",
    readContext({ enabled: false, automatic: true }),
  );
  const { extension, command } = editorSupport(pop, (_, show) =>
    show("inline"),
  );
  const doc = "【约3:16】";
  const view = new EditorView({
    parent: root,
    doc,
    extensions: [
      editorInfoField,
      editorLivePreviewField,
      markdown(),
      extension,
    ],
  });
  assert.ok(command(false, fakeEditor));
  const q = (s: string) => root.querySelector(s);
  assert.ok(!q(".bp-controls"));
  q(".bp-whole").click();
  assert.equal(q("strong").textContent, "约翰福音 第3章");
  assert.equal(q(".bp-copy").textContent, "复制当前章");
  for (const [scope, expected] of [
    ["original", "【约3:16】"],
    ["chapter", "【约3】"],
  ]) {
    q(".bp-more").click();
    const [a, b] = root.querySelectorAll(".bp-copy-menu select");
    a.value = scope;
    b.value = "citation";
    q(".bp-copy-menu button").click();
    await Promise.resolve();
    assert.equal(copied, expected);
  }
  q(".bp-original").click();
  q(".bp-next-chapter").click();
  q(".bp-copy").click();
  assert.match(copied, /^【约3:16】 /);
  q(".bp-return").click();
  assert.equal(q(".bp-original").getAttribute("aria-checked"), "true");
  assert.equal(view.state.doc.toString(), doc);
  view.destroy();
  w.close();
});

test("v0.4.1 Rb: restart retains separate local chapter defaults, never the navigation or choices", async () => {
  const shared = {
    saved: {
      format: "passage",
      extra: 42,
      styles: { body: { dark: { bold: true } } },
    },
  };
  const original = structuredClone(shared.saved);
  const local = new Map<string, unknown>([
    [displayKey, classic],
    [contextKey, { copy: { scope: "loaded", content: "both" } }],
  ]);
  const first = await loadPlugin(local, shared);
  first.refs()[0].click();
  const q = (s: string) => first.d.querySelector(s);
  q(".bp-whole").click();
  assert.equal(q(".bp-copy").textContent, "复制当前章");
  q(".bp-more").click();
  q(".bp-copy-menu select").value = "original";
  first.d.querySelectorAll(".bp-copy-menu button")[1].click();
  q(".bp-next-chapter").click();
  q(".bp-body p").click();
  assert.equal(q(".bp-copy").textContent, "复制所选（1）");
  first.close();
  const settings = local.get(contextKey);
  assert.equal(settings.chapterScope, "original");
  assert.equal(settings.copy.scope, "loaded");
  assert.deepEqual(shared.saved, original);
  for (const [store, scope] of [
    [local, "original"],
    [new Map([[displayKey, classic]]), "chapter"],
  ] as const) {
    const { d, refs, close } = await loadPlugin(store, shared);
    refs()[0].click();
    assert.equal(d.querySelectorAll(".bp-body p").length, 3);
    d.querySelector(".bp-whole").click();
    assert.equal(d.querySelector("strong").textContent, "创世记 第1章");
    assert.equal(d.querySelectorAll('[aria-checked="true"]').length, 0);
    d.querySelector(".bp-more").click();
    assert.equal(d.querySelector(".bp-copy-menu select").value, scope);
    close();
  }
  assert.deepEqual(shared.saved, original);
});

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const readerKey = "bible-peek:reader";
async function readingHost(options = {}, display = classic) {
  const host = await loadPlugin(
    new Map<string, unknown>([
      [displayKey, display],
      [readerKey, options],
    ]),
  );
  const q = (s: string) => host.d.querySelector(s)!;
  const click = (s: string) => {
    const el = q(s);
    // Exercise the public entry point even in jsdom, where hidden buttons
    // can be activated by HTMLElement.click().
    if (el.closest(".bp-action-menu[hidden]")) {
      el.closest(".bp-panel").querySelector(".bp-actions-toggle").click();
    }
    el.click();
  };
  const count = (s: string) => host.d.querySelectorAll(s).length;
  return { ...host, q, click, count };
}
test("v0.4.2 06a: popout document, tab, popout, native close and explicit resume after restart", async () => {
  const { workspace, refs, q, click, local, d, close } = await readingHost();
  const other = new JSDOM("<body></body>", { pretendToBeVisual: true }).window;
  workspace.windowDocument = other.document;
  workspace.emit("window-open", null, other);
  refs()[0].click();
  click(".bp-transfer");
  await settle();
  const inWindow = (s: string) => other.document.querySelector(s)!;
  assert.ok(inWindow("style"));
  inWindow(".bp-title").click();
  const input = inWindow(".bp-picker input");
  input.value = "约3";
  input.dispatchEvent(
    new other.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  inWindow(".bp-body p:nth-child(16)").click();
  inWindow(".bp-body").scrollTop = 318;
  inWindow(".bp-switch").click();
  await settle();
  assert.equal(workspace.leaves.size, 2);
  assert.equal(other.document.querySelector(".bp-reader"), null);
  assert.equal(q(".mock-tab .bp-body").scrollTop, 318);
  assert.equal(q('.bp-reader [aria-checked="true"] span').textContent, "3:16");
  assert.equal(local.get(readerKey).bounds.size.width, other.outerWidth);
  click(".bp-switch");
  await settle();
  assert.equal(workspace.leaves.size, 2);
  assert.equal(d.querySelector(".bp-reader"), null);
  assert.equal(inWindow(".bp-body").scrollTop, 318);
  assert.equal(inWindow(".bp-copy").textContent, "复制所选（1）");
  workspace.activeLeaf.detach();
  assert.equal(local.get(readerKey).last.raw, "【约3】");
  workspace.emit("window-close", null, other);
  assert.equal(other.document.querySelector("style"), null);
  other.close();
  close();
  const boot = await loadPlugin(local);
  assert.equal(boot.workspace.leaves.size, 1);
  boot.refs()[1].click();
  boot.d.querySelector(".bp-actions-toggle").click();
  boot.d.querySelector(".bp-transfer").click();
  await settle();
  assert.ok(boot.d.querySelector(".mock-window"));
  assert.deepEqual(boot.workspace.bounds, local.get(readerKey).bounds);
  boot.d.querySelector(".bp-reader .bp-title").click();
  [...boot.d.querySelectorAll(".bp-picker button")]
    .find((b) => b.textContent === "上次位置")
    .click();
  assert.equal(boot.d.querySelector(".bp-reader .bp-body").scrollTop, 318);
  assert.equal(boot.d.querySelector(".bp-reader [aria-checked=true]"), null);
  boot.close();
});

test("v0.4.2 06-1a: linked columns, steps, direct chapter, short names and per-view chapter override", async () => {
  const { plugin, root, refs, q, click, close, d, w } = await readingHost({
    short: true,
    chapters: "inline",
  });
  const article = d.createElement("article");
  root.append(article);
  article.textContent = "【约3】【创12】";
  plugin.process(article, { addChild() {} });
  article.querySelector(".bp-ref").click();
  click(".bp-inline .bp-title");
  assert.equal(q(".bp-books button").textContent, "创");
  assert.equal(q(".bp-chapters [aria-pressed=true]").textContent, "3");
  click(".bp-books button");
  assert.equal(d.querySelectorAll(".bp-chapters button").length, 50);
  click(".bp-chapters button:nth-child(12)");
  assert.equal(q(".bp-picker").dataset.step, "verse");
  assert.equal(d.querySelectorAll(".bp-verses button").length, 21);
  click(".bp-repick");
  assert.equal(q(".bp-picker").dataset.step, "chapter");
  click(".bp-chapters button:nth-child(1)");
  click(".bp-verses button:nth-child(3)");
  assert.equal(q(".bp-inline strong").textContent, "创世记 1:2");
  plugin.tab.display();
  for (const [name, value] of [
    ["使用书卷简称", false],
    ["点章号直接阅读", true],
  ] as const) {
    const field = plugin.tab.containerEl.querySelector(
      '[data-name="' + name + '"] input',
    );
    field.checked = value;
    field.dispatchEvent(new w.Event("change"));
  }
  click(".bp-inline .bp-title");
  assert.equal(q(".bp-books button").textContent, "创世记");
  click(".bp-chapters button:nth-child(2)");
  assert.equal(q(".bp-inline strong").textContent, "创世记 第2章");
  refs()[0].click();
  assert.ok(q(".bp-popover"));
  close();
});

test("v0.4.2 06-1b: 21 different chapters, revisit, clear, persisted opt out and restart", async () => {
  const { plugin, refs, q, click, local, w, close } = await readingHost();
  refs()[0].click();
  click(".bp-whole");
  for (let i = 0; i < 20; i++) click(".bp-next-chapter");
  const recent = () => local.get(readerKey).recent;
  assert.equal(recent().length, 20);
  assert.equal(recent()[0], "【创21】");
  assert.equal(recent().at(-1), "【创2】");
  click(".bp-title");
  const select = q('[aria-label="最近阅读"]');
  select.value = "【创2】";
  select.dispatchEvent(new w.Event("change"));
  assert.equal(q(".bp-title strong").textContent, "创世记 第2章");
  assert.equal(new Set(recent()).size, 20);
  assert.equal(recent()[0], "【创2】");
  plugin.tab.display();
  const row = plugin.tab.containerEl.querySelector(
    '[data-name="记录最近阅读"]',
  );
  row.querySelector("button").click();
  assert.deepEqual(recent(), []);
  row.querySelector("input").checked = false;
  row.querySelector("input").dispatchEvent(new w.Event("change"));
  click(".bp-next-chapter");
  close();
  const reboot = await loadPlugin(local);
  reboot.refs()[0].click();
  reboot.d.querySelector(".bp-title").click();
  assert.equal(reboot.d.querySelector('[aria-label="最近阅读"]'), null);
  assert.deepEqual(recent(), []);
  reboot.close();
});

test("v0.4.2 09-1a: cancel pending, fail creation/reveal/switch and keep both sides intact", async () => {
  const { refs, workspace, q, click, count, close } = await readingHost();
  refs()[0].click();
  click(".bp-body p");
  workspace.opening = async () => {
    throw Error("denied");
  };
  click(".bp-transfer");
  await settle();
  assert.equal(workspace.leaves.size, 1);
  assert.equal(q(".bp-copy").textContent, "复制所选（1）");
  let finish!: () => void;
  workspace.opening = () => new Promise<void>((resolve) => (finish = resolve));
  click(".bp-transfer");
  await settle();
  click(".bp-transfer");
  finish();
  await settle();
  assert.equal(workspace.leaves.size, 1);
  assert.equal(count(".bp-reader"), 0);
  workspace.opening = undefined;
  click(".bp-transfer");
  await settle();
  assert.equal(count(".bp-popover"), 0);
  workspace.setActiveLeaf(workspace.note);
  refs()[1].click();
  const old = q(".bp-reader");
  const source = q(".bp-popover");
  workspace.revealLeaf = async () => {
    throw Error("refused");
  };
  click(".bp-popover .bp-transfer");
  await settle();
  click(".bp-switch");
  await settle();
  assert.equal(q(".bp-reader"), old);
  assert.equal(q(".bp-popover"), source);
  assert.equal(q(".bp-reader .bp-copy").textContent, "复制所选（1）");
  assert.equal(workspace.leaves.size, 2);
  close();
});

test("v0.4.2 09-1b: independently disable position, range or selection and detach kept choices", async () => {
  for (const off of ["position", "range", "choices", "none"]) {
    const { refs, q, click, count, close } = await readingHost({
      [off]: false,
      keep: true,
    });
    refs()[0].click();
    click(".bp-after");
    click(".bp-body p");
    q(".bp-body").scrollTop = 127;
    assert.ok(q(".bp-default").classList.contains("bp-keep"));
    click(".bp-keep");
    await settle();
    assert.equal(
      q(".bp-reader .bp-body").scrollTop,
      off === "position" ? 0 : 127,
    );
    assert.equal(count(".bp-reader .bp-body p"), off === "range" ? 3 : 6);
    assert.equal(
      count(".bp-reader [aria-checked=true]"),
      off === "choices" ? 0 : 1,
    );
    click(".bp-reader .bp-body p:nth-child(2)");
    click(".bp-popover .bp-body p");
    assert.equal(
      count(".bp-reader [aria-checked=true]"),
      off === "choices" ? 1 : 2,
    );
    if (off === "choices") {
      click(".bp-popover .bp-keep");
      await settle();
      assert.equal(count(".bp-reader [aria-checked=true]"), 1);
    }
    close();
  }
});

test("v0.4.2 09-2a, 11a: three entry points, same citation in separate blocks, one reader, scoped transfer", async () => {
  const { root, refs, plugin, q, click, count, workspace, close, d } =
    await readingHost({ chapters: "inline" });
  const extra = d.createElement("article");
  extra.textContent = "【创1】【创1】";
  root.append(extra);
  plugin.process(extra, { addChild() {} });
  for (const a of extra.querySelectorAll(".bp-ref")) a.click();
  click(".bp-inline .bp-body p");
  refs()[0].click();
  click(".bp-popover .bp-pin");
  refs()[1].click();
  assert.equal(count(".bp-inline"), 2);
  assert.equal(count(".bp-popover"), 2);
  click(".bp-pinned .bp-keep");
  await settle();
  assert.equal(count(".bp-popover"), 2);
  workspace.setActiveLeaf(workspace.note);
  click(".bp-inline .bp-transfer");
  await settle();
  assert.equal(count(".bp-inline"), 1);
  assert.equal(count(".bp-inline [aria-checked=true]"), 0);
  assert.equal(count(".bp-reader [aria-checked=true]"), 1);
  assert.equal(count(".bp-popover"), 2);
  workspace.setActiveLeaf(workspace.note);
  click(".bp-popover:not(.bp-pinned) .bp-transfer");
  await settle();
  assert.equal(q(".bp-reader strong").textContent, "希伯来书 11:8");
  assert.equal(count(".bp-pinned"), 1);
  assert.equal(count(".bp-popover"), 1);
  assert.equal(workspace.leaves.size, 2);
  workspace.setActiveLeaf(workspace.note);
  click(".bp-pinned .bp-transfer");
  await settle();
  assert.equal(count(".bp-popover"), 0);
  assert.equal(count(".bp-reader"), 1);
  click(".bp-reader .bp-close");
  refs()[1].click();
  assert.equal(count(".bp-reader"), 0);
  assert.equal(count(".bp-popover"), 1);
  assert.equal(plugin.commands.size, 3);
  close();
});

test("v0.4.2 09-2b, Ra: tab round trip, null file, Esc order, native close, note change and unloading", async () => {
  const { workspace, refs, q, click, count, close, w, d, plugin } =
    await readingHost({ host: "tab" });
  refs()[0].click();
  click(".bp-pin");
  refs()[1].click();
  const pinned = q(".bp-pinned");
  click(".bp-keep");
  await settle();
  const tab = workspace.activeLeaf;
  const esc = (target: Element | Document, composing = false) =>
    target.dispatchEvent(
      new w.KeyboardEvent("keydown", {
        key: "Escape",
        isComposing: composing,
        bubbles: true,
      }),
    );
  workspace.emit("file-open", null);
  assert.ok(pinned.hidden);
  assert.equal(count(".bp-popover"), 2);
  workspace.setActiveLeaf(workspace.note);
  assert.equal(pinned.hidden, false);
  workspace.setActiveLeaf(tab);
  click(".bp-reader .bp-title");
  esc(q(".bp-picker input"), true);
  assert.ok(q(".bp-picker"));
  esc(q(".bp-picker input"));
  assert.equal(count(".bp-picker"), 0);
  esc(q(".bp-reader"));
  assert.equal(count(".bp-reader"), 0);
  assert.equal(count(".bp-popover"), 2);
  esc(d);
  assert.equal(count(".bp-popover"), 1);
  assert.equal(q(".bp-pinned"), pinned);
  click(".bp-keep");
  await settle();
  workspace.activeLeaf.detach();
  assert.equal(count(".bp-pinned"), 1);
  workspace.note.file = "另一篇.md";
  workspace.emit("file-open", { path: workspace.note.file });
  assert.equal(count(".bp-popover"), 0);
  refs()[0].click();
  click(".bp-keep");
  await settle();
  const toggle = plugin.commands.get("toggle-preview").callback;
  toggle();
  assert.equal(count(".bp-panel,.bp-ref"), 0);
  toggle();
  assert.equal(count(".bp-ref"), 2);
  refs()[0].click();
  assert.equal(count(".bp-popover"), 1);
  close();
  assert.ok([...workspace.events.values()].every((set) => !set.size));
  assert.equal(workspace.factories.size, 0);
  assert.equal(workspace.leaves.size, 1);
});

test("v0.4.2 09-3a: independent, locked, following, failed render, editing and closed fallbacks", async () => {
  const { workspace, refs, q, click, count, close, d } = await readingHost(
    { host: "tab" },
    recommended,
  );
  refs()[0].click();
  click(".bp-transfer");
  await settle();
  workspace.setActiveLeaf(workspace.note);
  refs()[1].click();
  assert.equal(count(".bp-inline"), 1);
  click(".bp-inline .bp-close");
  click(".bp-follow");
  click(".bp-lock");
  refs()[1].click();
  assert.equal(q(".bp-reader strong").textContent, "创世记 1:1-3");
  assert.equal(count(".bp-inline"), 1);
  click(".bp-inline .bp-close");
  click(".bp-lock");
  refs()[1].focus();
  refs()[1].click();
  assert.equal(d.activeElement, refs()[1]);
  assert.equal(workspace.activeLeaf, workspace.note);
  assert.equal(q(".bp-reader strong").textContent, "希伯来书 11:8");
  assert.ok(q(".bp-reader .bp-extended .bp-original"));
  assert.equal(count(".bp-inline"), 0);
  const host = q(".bp-reader-host");
  const append = host.append;
  host.append = () => {
    throw Error("render failed");
  };
  refs()[0].click();
  host.append = append;
  assert.equal(q(".bp-reader strong").textContent, "希伯来书 11:8");
  assert.equal(count(".bp-inline"), 1);
  click(".bp-inline .bp-close");
  click(".bp-reader .bp-title");
  refs()[0].click();
  assert.ok(q(".bp-picker"));
  assert.equal(count(".bp-inline"), 1);
  click(".bp-reader .bp-close");
  refs()[1].click();
  assert.equal(count(".bp-inline"), 2);
  assert.equal(count(".bp-reader"), 0);
  close();
});

test("v0.4.2 09-3b: follow keeps pin and choices across books, explicit transfer replaces or clears", async () => {
  const { workspace, refs, click, q, count, close } = await readingHost();
  refs()[0].click();
  click(".bp-body p");
  click(".bp-pin");
  click(".bp-keep");
  await settle();
  click(".bp-follow");
  workspace.setActiveLeaf(workspace.note);
  const pin = q(".bp-pinned");
  refs()[1].click();
  assert.equal(count(".bp-popover"), 1);
  assert.equal(q(".bp-reader strong").textContent, "希伯来书 11:8");
  assert.equal(count(".bp-reader [aria-checked=true]"), 0);
  refs()[0].click();
  assert.equal(count(".bp-reader [aria-checked=true]"), 1);
  assert.equal(q(".bp-pinned"), pin);
  click(".bp-reader .bp-body p:nth-child(2)");
  assert.equal(count(".bp-reader [aria-checked=true]"), 2);
  assert.equal(count(".bp-pinned [aria-checked=true]"), 1);
  click(".bp-pinned .bp-keep");
  await settle();
  assert.equal(count(".bp-reader [aria-checked=true]"), 1);
  click(".bp-pinned .bp-body p");
  click(".bp-pinned .bp-keep");
  await settle();
  assert.equal(count(".bp-reader [aria-checked=true]"), 0);
  close();
});

test("v0.4.2 11a, Ra: real CodeMirror click follows, cursor command stays local, no doc transaction or selection change", async () => {
  const { plugin, root, refs, workspace, click, q, close, w } =
    await readingHost({ follow: true, host: "tab" }, recommended);
  const doc = "【来11:8】";
  const view = new EditorView({
    parent: root,
    doc,
    extensions: [
      markdown(),
      editorLivePreviewField,
      editorInfoField,
      plugin.extension,
    ],
  });
  const anchor = view.dom.querySelector(".bp-ref")!;
  // As in the editor baseline, isolate the capture handler from jsdom's native selection emulation.
  anchor.addEventListener("mousedown", (e) => e.stopPropagation());
  const lookup = () => {
    anchor.dispatchEvent(new w.MouseEvent("mousedown", { bubbles: true }));
    anchor.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  };
  refs()[0].click();
  click(".bp-inline .bp-transfer");
  await settle();
  workspace.setActiveLeaf(workspace.note);
  const cmd = plugin.commands.get("show-at-cursor").editorCheckCallback;
  assert.ok(cmd(false, fakeEditor));
  assert.equal(q(".bp-popover strong").textContent, "希伯来书 11:8");
  assert.equal(q(".bp-reader strong").textContent, "创世记 1:1-3");
  click(".bp-popover .bp-close");
  view.focus();
  const before = view.state.selection;
  lookup();
  assert.ok(view.hasFocus);
  assert.equal(q(".bp-reader strong").textContent, "希伯来书 11:8");
  assert.equal(view.state.doc.toString(), doc);
  assert.ok(view.state.selection.eq(before));
  view.destroy();
  close();
});

test("v0.4.2 Ra: mobile full screen, keyboard-free return and tab transfer preserve original preview", async () => {
  Platform.isMobile = true;
  try {
    const { refs, q, click, count, close, d } = await readingHost(
      {},
      recommended,
    );
    readingClick(refs()[0], 100);
    readingClick(refs()[0], 160);
    assert.equal(count(".bp-inline"), 1);
    click(".bp-keep");
    await settle();
    assert.equal(q(".bp-fullscreen .bp-close").textContent, "返回");
    click(".bp-reader .bp-body p");
    click(".bp-switch");
    await settle();
    assert.equal(count(".bp-fullscreen"), 0);
    assert.equal(count(".mock-tab [aria-checked=true]"), 1);
    click(".bp-switch");
    await settle();
    click(".bp-fullscreen .bp-close");
    assert.equal(count(".bp-reader"), 0);
    assert.equal(count(".bp-inline"), 1);
    assert.equal(
      d.activeElement.matches("input,textarea,[contenteditable=true]"),
      false,
    );
    close();
  } finally {
    Platform.isMobile = false;
  }
});

test("v0.4.2 Rb, 11a: independent vault storage, no auto reader or restored choices, preserve shared data and fixture bytes", async () => {
  const fixture = readFileSync("test-vault/示例笔记.md");
  const shared = {
    saved: {
      format: "passage",
      styles: { body: { light: { bold: true } } },
      foreign: { n: 1 },
    },
  };
  const original = JSON.stringify(shared);
  const local = new Map<string, unknown>([[displayKey, classic]]);
  const first = await loadPlugin(local, shared);
  first.refs()[0].click();
  first.d.querySelector(".bp-actions-toggle").click();
  first.d.querySelector(".bp-transfer").click();
  await settle();
  first.d.querySelector(".bp-follow").click();
  first.d.querySelector(".bp-body p").click();
  first.close();
  assert.equal(local.get(readerKey).follow, true);
  assert.doesNotMatch(
    JSON.stringify(local.get(readerKey)),
    /selected|创世记|起初，神/,
  );
  assert.equal(JSON.stringify(shared), original);
  for (const storage of [new Map([[displayKey, classic]]), local]) {
    const next = await loadPlugin(storage, shared);
    assert.equal(next.d.querySelector(".bp-reader"), null);
    next.refs()[1].click();
    assert.ok(next.d.querySelector(".bp-popover"));
    next.d.querySelector(".bp-actions-toggle").click();
    next.d.querySelector(".bp-keep").click();
    await settle();
    assert.equal(
      next.d.querySelector(".bp-follow").getAttribute("aria-pressed"),
      String(storage === local),
    );
    assert.equal(next.d.querySelector("[aria-checked=true]"), null);
    assert.equal(
      storage.get(readerKey).recent.length,
      storage === local ? 2 : 1,
    );
    assert.match(
      next.d.head.querySelector("style").textContent,
      /--bp-weight: bold/,
    );
    next.close();
  }
  assert.deepEqual(fixture, readFileSync("test-vault/示例笔记.md"));
  assert.deepEqual(fixture, readFileSync("示例笔记.md"));
});

test("v0.4.2 09-2b: source leaf removal disposes its pin, orphan views rejected and pending unload cancels", async () => {
  const { root, workspace, refs, click, count, plugin, close } =
    await readingHost();
  const orphan = workspace.getLeaf("tab");
  await orphan.setViewState({ type: "bible-peek-reader" });
  await settle();
  assert.equal(workspace.leaves.size, 1);
  root.className = "workspace-leaf";
  refs()[0].click();
  click(".bp-pin");
  root.remove();
  workspace.emit("layout-change");
  assert.equal(count(".bp-pinned"), 0);
  document.body.append(root);
  refs()[0].click();
  let finish!: () => void;
  workspace.opening = () => new Promise<void>((resolve) => (finish = resolve));
  click(".bp-keep");
  await settle();
  plugin.commands.get("toggle-preview").callback();
  finish();
  await settle();
  assert.equal(count(".bp-panel"), 0);
  assert.equal(workspace.leaves.size, 1);
  close();
});

test("v0.4.2 09-3a, 09-2b: locked 创12:1, follow 来11:8 in a hidden tab, restore target when visible and recycle note leaf", async () => {
  const { workspace, root, plugin, click, q, count, close, d } =
    await readingHost({ host: "tab" });
  const article = d.createElement("article");
  root.append(article);
  article.textContent = "【创12:1】【来11:8】【诗篇】";
  plugin.process(article, { addChild() {} });
  const [gen, heb, ps] = article.querySelectorAll(".bp-ref");
  gen.click();
  click(".bp-pin");
  click(".bp-keep");
  await settle();
  const tab = workspace.activeLeaf;
  click(".bp-follow");
  click(".bp-lock");
  workspace.setActiveLeaf(workspace.note);
  heb.click();
  assert.equal(q(".bp-reader strong").textContent, "创世记 12:1");
  assert.equal(
    q(".bp-popover:not(.bp-pinned) strong").textContent,
    "希伯来书 11:8",
  );
  click(".bp-popover:not(.bp-pinned) .bp-close");
  click(".bp-lock");
  heb.click();
  assert.equal(count(".bp-popover"), 1);
  assert.equal(q(".bp-pinned strong").textContent, "创世记 12:1");
  const body = q(".bp-reader .bp-body");
  assert.equal(q(".bp-reader strong").textContent, "希伯来书 11:8");
  Object.defineProperty(body, "clientHeight", { value: 350 });
  body.querySelector("p").getBoundingClientRect = () => ({
    top: 140,
    bottom: 180,
  });
  workspace.setActiveLeaf(tab);
  assert.equal(body.scrollTop, 140);
  workspace.setActiveLeaf(workspace.note);
  ps.click();
  assert.equal(count(".bp-popover .bp-picker"), 1);
  assert.equal(count(".bp-reader .bp-picker"), 0);
  workspace.setActiveLeaf(tab);
  workspace.note.file = "替换后的笔记.md";
  workspace.emit("layout-change");
  assert.equal(count(".bp-popover"), 0);
  assert.equal(count(".bp-reader"), 1);
  close();
});

test("v0.4.2 09-1a/b: repeated clicks during reveal, cancelled existing reader, independent ranges and original order", async () => {
  const { workspace, refs, root, plugin, click, q, count, close, d } =
    await readingHost({ host: "tab" });
  refs()[0].click();
  click(".bp-transfer");
  await settle();
  click(".bp-reader .bp-body p");
  const old = q(".bp-reader");
  workspace.setActiveLeaf(workspace.note);
  refs()[1].click();
  const reveal = workspace.revealLeaf;
  let finish!: () => void;
  workspace.revealLeaf = () =>
    new Promise<void>((resolve) => (finish = resolve));
  click(".bp-transfer");
  click(".bp-keep");
  click(".bp-transfer");
  finish();
  await settle();
  assert.equal(q(".bp-reader"), old);
  assert.equal(count(".bp-reader [aria-checked=true]"), 1);
  assert.ok(q(".bp-popover"));
  workspace.revealLeaf = reveal;
  click(".bp-popover .bp-close");
  const extra = d.createElement("article");
  extra.textContent = "【创1,3,5】";
  root.append(extra);
  plugin.process(extra, { addChild() {} });
  extra.querySelector(".bp-ref").click();
  click(".bp-popover .bp-next-chapter");
  click(".bp-keep");
  await settle();
  click(".bp-reader .bp-next-chapter");
  assert.equal(q(".bp-reader strong").textContent, "创世记 第5章");
  assert.equal(q(".bp-popover strong").textContent, "创世记 第3章");
  click(".bp-reader .bp-return");
  assert.equal(q(".bp-reader strong").textContent, "创世记 第1章");
  close();
});

test("v0.4.2 四键: verse preview, context menu, chapter return, pin and independent reader", async () => {
  const { plugin, root, d, click, q, close } = await readingHost();
  const sample = d.createElement("article");
  root.append(sample);
  sample.textContent = "【彼后1:5】";
  plugin.process(sample, { addChild() {} });
  sample.querySelector(".bp-ref").click();
  const panel = q(".bp-popover");
  const nav = () =>
    [...panel.querySelectorAll(".bp-nav button:not([hidden])")].map(
      (b) => b.textContent,
    );
  const menu = q(".bp-action-menu");
  const items = () =>
    [...menu.querySelectorAll("button:not([hidden])")].map(
      (b) => b.classList[0],
    );
  const four = ["↑ 前 3 条", "↓ 后 3 条", "整章", "更多 ⋯"];
  assert.deepEqual(nav(), four);
  assert.ok(menu.hidden);
  click(".bp-actions-toggle");
  assert.equal(menu.hidden, false);
  assert.deepEqual(items(), ["bp-transfer", "bp-keep"]);
  assert.equal(d.activeElement, q(".bp-transfer"));
  click(".bp-actions-toggle");
  click(".bp-before");
  assert.deepEqual(nav(), four);
  click(".bp-actions-toggle");
  assert.deepEqual(items(), [
    "bp-transfer",
    "bp-keep",
    "bp-locate",
    "bp-reset",
  ]);
  click(".bp-locate");
  assert.ok(menu.hidden);
  assert.equal(d.activeElement, q(".bp-actions-toggle"));
  assert.equal(panel.querySelectorAll("p").length, 4);
  click(".bp-reset");
  assert.equal(panel.querySelectorAll("p").length, 1);
  assert.deepEqual(items(), ["bp-transfer", "bp-keep"]);
  click(".bp-whole");
  assert.deepEqual(nav(), ["上一章", "下一章", "返回原节", "更多 ⋯"]);
  assert.deepEqual(items(), ["bp-transfer", "bp-keep", "bp-locate"]);
  click(".bp-next-chapter");
  assert.deepEqual(items(), ["bp-transfer", "bp-keep"]);
  click(".bp-return");
  assert.deepEqual(nav(), four);
  click(".bp-pin");
  click(".bp-pinned .bp-keep");
  await settle();
  assert.ok(menu.hidden);
  assert.ok(panel.isConnected);
  assert.equal(q(".bp-reader strong").textContent, "彼得后书 1:5");
  assert.equal(d.querySelector(".bp-reader .bp-actions-toggle"), null);
  close();
});

test("v0.4.2 四键: Escape and IME, copy and picker overlays, two inline previews and preferred order", async () => {
  const { refs, q, d, w, click, close } = await readingHost(
    { keep: true },
    recommended,
  );
  refs()[0].click();
  refs()[1].click();
  const [one, two] = d.querySelectorAll(".bp-inline");
  const toggle = one.querySelector(".bp-actions-toggle");
  toggle.click();
  const menu = one.querySelector(".bp-action-menu");
  const other = two.querySelector(".bp-action-menu");
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.equal(d.activeElement, one.querySelector(".bp-keep"));
  assert.ok(other.hidden);
  const esc = (composing: boolean) =>
    d.activeElement.dispatchEvent(
      new w.KeyboardEvent("keydown", {
        bubbles: true,
        key: "Escape",
        isComposing: composing,
      }),
    );
  esc(true);
  assert.equal(menu.hidden, false);
  esc(false);
  assert.ok(menu.hidden);
  assert.equal(d.activeElement, toggle);
  toggle.click();
  click(".bp-more");
  assert.ok(menu.hidden);
  assert.ok(q(".bp-copy-menu"));
  esc(false);
  toggle.click();
  click(".bp-title");
  assert.ok(menu.hidden);
  assert.ok(q(".bp-picker"));
  esc(false);
  two.querySelector(".bp-actions-toggle").click();
  assert.equal(other.hidden, false);
  assert.ok(menu.hidden);
  close();
});

test("v0.4.2 四键: menu first on Escape, independent extension preferences, no dead buttons", async () => {
  for (const enabled of [false, true]) {
    const host = await loadPlugin(
      new Map<string, unknown>([
        [displayKey, classic],
        [contextKey, { enabled, before: 10, after: 12, navigation: "reset" }],
      ]),
    );
    const { refs, d, w, close } = host;
    refs()[1].click();
    const panel = d.querySelector(".bp-popover");
    const labels = [
      ...panel.querySelectorAll(".bp-nav button:not([hidden])"),
    ].map((b) => b.textContent);
    assert.deepEqual(
      labels,
      enabled
        ? ["↑ 前 10 条", "↓ 后 12 条", "整章", "更多 ⋯"]
        : ["整章", "更多 ⋯"],
    );
    if (enabled) panel.querySelector(".bp-after").click();
    const toggle = panel.querySelector(".bp-actions-toggle");
    toggle.click();
    assert.equal(panel.querySelector(".bp-action-menu .bp-locate"), null);
    assert.equal(
      !!panel.querySelector(".bp-action-menu .bp-reset:not([hidden])"),
      enabled,
    );
    const esc = () =>
      d.activeElement.dispatchEvent(
        new w.KeyboardEvent("keydown", { bubbles: true, key: "Escape" }),
      );
    esc();
    assert.equal(d.activeElement, toggle);
    assert.ok(panel.isConnected);
    esc();
    assert.ok(!panel.isConnected);
    close();
  }
});
