import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const zip = manifest.id + "-v" + manifest.version + ".zip";
const prefix = manifest.id + "/";
const files = ["main.js", "styles.css", "manifest.json", "source.json"];

function readArchive(read = readFileSync) {
  const bytes = read(zip);
  const digest = createHash("sha256").update(bytes).digest("hex");
  assert.equal(read(zip + ".sha256", "utf8").trim(), digest + "  " + zip);
  return unzipSync(bytes);
}

function verifyContents(entries) {
  assert.deepEqual(
    Object.keys(entries),
    files.map((f) => prefix + f),
  );
  const packaged = JSON.parse(Buffer.from(entries[prefix + "manifest.json"]));
  assert.equal(packaged.version, manifest.version, "wrong package version");
  for (const f of files) {
    const path = prefix + f;
    assert.ok(readFileSync("dist/" + path).equals(entries[path]), path);
  }
}

test("missing current archive fails without falling back to an old release", () => {
  const requested = [];
  assert.throws(
    () =>
      readArchive((path) => {
        requested.push(path);
        throw new Error("missing archive");
      }),
    /missing archive/,
  );
  assert.deepEqual(requested, [manifest.id + "-v" + manifest.version + ".zip"]);
});

test("reject a damaged archive, stale version or modified file", () => {
  const bytes = readFileSync(zip);
  bytes[0] ^= 1;
  assert.throws(
    () =>
      readArchive((path) =>
        path === zip ? bytes : readFileSync(path, "utf8"),
      ),
    { code: "ERR_ASSERTION" },
  );
  const entries = readArchive();
  assert.throws(
    () =>
      verifyContents({
        ...entries,
        [prefix + "manifest.json"]: Buffer.from('{"version":"stale"}'),
      }),
    /wrong package version/,
  );
  entries[prefix + "styles.css"][0] ^= 1;
  assert.throws(() => verifyContents(entries), /styles\.css/);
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
function boot(bundle) {
  const module = { exports: {} };
  const sandbox = {
    module,
    require(id) {
      assert.ok(Object.hasOwn(host, id));
      return host[id];
    },
  };
  runInNewContext(bundle, sandbox, { timeout: 4000 });
  const plugin = new module.exports.default();
  plugin.onload();
  return plugin;
}
test("archive integrity and clean offline boot twice with stubbed Obsidian APIs", () => {
  assert.equal(manifest.id, "bible-peek");
  assert.equal(
    manifest.version,
    JSON.parse(readFileSync("package.json")).version,
  );
  const entries = readArchive();
  verifyContents(entries);
  const bundle = Buffer.from(entries[prefix + "main.js"]).toString("utf8");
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
    const plugin = boot(bundle);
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
