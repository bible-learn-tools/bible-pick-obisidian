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
test("installed bundle uses only host modules and no network or vault writes", () => {
  const js = readFileSync("dist/bible-peek/main.js", "utf8");
  assert.doesNotMatch(js, /\bfetch\(|XMLHttpRequest|\.vault\.|\.adapter\./);
  for (const m of js.matchAll(/require\("([^"]+)"\)/g))
    assert.match(m[1], /^(obsidian|@codemirror\/(state|language|view))$/);
});
