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
import { parse, references, label, lookup, formatCopy } from "../src/scripture";
import { books } from "../data/bible.json";
const ref = (s: string) => parse("【" + s + "】")!;
const labels = (s: string) => lookup(ref(s)).rows.map(label);
test("66 books, every full name, alias and every indexed verse", () => {
  assert.equal(Object.keys(books).length, 66);
  let verses = 0;
  for (const [id, b] of Object.entries(books)) {
    for (const a of [b.name, ...b.short]) assert.equal(ref(a + "1:1").book, id);
    for (const [ch, a, z, txt, endChapter = ch] of JSON.parse(b.rows)) {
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
  assert.ok(box().textContent.includes("亚伯拉罕因著信"));
  let copied = "";
  Object.defineProperty(w.navigator, "clipboard", {
    value: { writeText: (s: string) => (copied = s) },
  });
  box().querySelector("button").click();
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
  const pop = new Popover(() => format);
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
