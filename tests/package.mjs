import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";

const zip = "bible-peek-v0.1.0.zip";
const unpack = (f) =>
  execFileSync("unzip", ["-p", zip, "bible-peek/" + f], {
    maxBuffer: 6 * 1024 * 1024,
  });
const require = createRequire(import.meta.url);
const { StateField } = require("@codemirror/state");
const { EditorView } = require("@codemirror/view");
const createField = (value) =>
  StateField.define({ create: () => value, update: (v) => v });
const fields = {
  editorLivePreviewField: createField(true),
  editorInfoField: createField({ editor: {} }),
};
class Plugin {
  app = { workspace: { on: () => ({}) } };
  cleanup = [];
  registerMarkdownPostProcessor(processor) {
    this.post = processor;
  }
  registerEditorExtension(extension) {
    this.extension = extension;
  }
  registerEvent() {}
  register(callback) {
    this.cleanup.push(callback);
  }
  addCommand(cmd) {
    this.command = cmd;
  }
  unload() {
    for (const fn of this.cleanup.reverse()) fn();
  }
}
class MarkdownRenderChild extends Plugin {}
const host = { obsidian: { Plugin, MarkdownRenderChild, ...fields } };
for (const name of ["language", "state", "view"])
  host["@codemirror/" + name] = require("@codemirror/" + name);
function boot() {
  const module = { exports: {} };
  const sandbox = {
    module,
    require(id) {
      assert.ok(Object.hasOwn(host, id));
      return host[id];
    },
  };
  runInNewContext(unpack("main.js").toString(), sandbox, { timeout: 4000 });
  const plugin = new module.exports.default();
  plugin.onload();
  return plugin;
}
test("archive integrity and clean offline boot twice with stubbed Obsidian APIs", () => {
  for (const f of ["manifest.json", "main.js", "styles.css", "source.json"])
    assert.ok(unpack(f).equals(readFileSync("dist/bible-peek/" + f)), f);
  const file = "test-vault/示例笔记.md";
  const before = readFileSync(file);
  const { window: w } = new JSDOM(
    "<main>【创11:30-12:3】、【诗119:1-176】</main>",
    { pretendToBeVisual: true },
  );
  const doc = w.document;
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
  ])
    Object.defineProperty(globalThis, k, { value: w[k], configurable: true });
  const main = doc.querySelector("main"),
    html = main.innerHTML;
  for (let i = 0; i < 2; i++) {
    const plugin = boot();
    const children = [];
    plugin.post(main, {
      addChild(child) {
        children.push(child);
      },
    });
    const [cross, long] = main.querySelectorAll(".bp-ref");
    cross.click();
    assert.equal(doc.querySelectorAll(".bp-body p").length, 6);
    long.click();
    assert.equal(doc.querySelectorAll(".bp-body p").length, 176);
    const view = new EditorView({
      doc: "【创12:1】",
      parent: doc.body,
      extensions: [...Object.values(fields), plugin.extension],
    });
    assert.equal(view.dom.querySelector(".bp-ref").textContent, "【创12:1】");
    assert.ok(
      plugin.command.editorCheckCallback(
        false,
        view.state.field(fields.editorInfoField).editor,
      ),
    );
    assert.ok(
      doc.querySelector(".bp-body").textContent.includes("耶和华对亚伯兰说"),
    );
    assert.equal(view.state.doc.toString(), "【创12:1】");
    plugin.unload();
    view.destroy();
    for (const c of children) c.unload();
    assert.equal(main.innerHTML, html);
    assert.equal(doc.querySelector(".bp-popover"), null);
  }
  assert.ok(readFileSync(file).equals(before));
  w.close();
});
