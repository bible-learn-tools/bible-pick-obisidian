import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const filename = `${manifest.id}-v${manifest.version}.zip`;
const zip = `releases/v${manifest.version}/${filename}`;
const prefix = manifest.id + "/";
const files = ["main.js", "styles.css", "manifest.json", "source.json"];

function readArchive(read = readFileSync) {
  const bytes = read(zip);
  const digest = createHash("sha256").update(bytes).digest("hex");
  assert.equal(read(zip + ".sha256", "utf8").trim(), digest + "  " + filename);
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
  assert.deepEqual(requested, [
    `releases/v${manifest.version}/bible-peek-v${manifest.version}.zip`,
  ]);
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
const { StateField, StateEffect } = require("@codemirror/state");
const { EditorView } = require("@codemirror/view");
const createField = (value) =>
  StateField.define({ create: () => value, update: (v) => v });
const fields = {
  editorLivePreviewField: createField(true),
  editorInfoField: createField({ editor: {} }),
};
class Plugin {
  events = {};
  app = {
    workspace: {
      on: (name, fn) => {
        this.events[name] = fn;
        return {};
      },
      updateOptions: () => {},
      onLayoutReady: (fn) => fn(),
      getLeavesOfType: () => [],
    },
  };
  async loadData() {
    return this.data;
  }
  async saveData(data) {
    this.data = data;
  }
  commands = new Map();
  addSettingTab(tab) {
    this.tab = tab;
  }
  cleanup = [];
  registerMarkdownPostProcessor(processor) {
    this.post = processor;
  }
  registerEditorExtension(extension) {
    this.extension = extension;
  }
  registerEvent() {}
  registerView() {}
  register(callback) {
    this.cleanup.push(callback);
  }
  addCommand(cmd) {
    this.commands.set(cmd.id, cmd);
  }
  unload() {
    for (const fn of this.cleanup.reverse()) fn();
  }
}
class MarkdownRenderChild extends Plugin {}
class Setting {
  constructor(container) {
    this.container = container;
  }
  setName() {
    return this;
  }
  setDesc() {
    return this;
  }
  addOption() {
    return this;
  }
  addOptions() {
    return this;
  }
  setHeading() {
    return this;
  }
  setLimits() {
    return this;
  }
  setDynamicTooltip() {
    return this;
  }
  addSlider(callback) {
    callback(this);
    return this;
  }
  addColorPicker(callback) {
    callback(this);
    return this;
  }
  addButton(callback) {
    const button = this.container.ownerDocument.createElement("button");
    this.container.append(button);
    callback({
      setButtonText(text) {
        button.textContent = text;
        return this;
      },
      setCta() {
        return this;
      },
      onClick(fn) {
        button.onclick = fn;
      },
    });
    return this;
  }
  addDropdown(callback) {
    this.container.dropdown = this;
    callback(this);
    return this;
  }
  addToggle(callback) {
    this.container.toggle = this;
    callback(this);
    return this;
  }
  setValue(enabled) {
    this.enabled = enabled;
    return this;
  }
  onChange(handler) {
    this.change = handler;
  }
}
const host = {
  obsidian: {
    Plugin,
    ItemView: class {},
    Modal: class {
      contentEl = document.createElement("dialog");
      setTitle(name) {
        this.contentEl.title = name;
      }
      open() {
        document.body.append(this.contentEl);
      }
      close() {
        this.contentEl.remove();
        this.onClose();
      }
    },
    MarkdownRenderChild,
    Setting,
    Notice: class {},
    PluginSettingTab: class {},
    Platform: { isMobile: false },
    ...fields,
  },
};
for (const name of ["language", "state", "view"])
  host["@codemirror/" + name] = require("@codemirror/" + name);
async function boot(bundle, storage = new Map(), mobile = false, data) {
  host.obsidian.Platform.isMobile = mobile;
  const module = { exports: {} };
  const sandbox = {
    module,
    document: globalThis.document,
    require(id) {
      assert.ok(Object.hasOwn(host, id));
      return host[id];
    },
  };
  runInNewContext(bundle, sandbox, { timeout: 4000 });
  const plugin = new module.exports.default();
  plugin.app.loadLocalStorage = (key) => storage.get(key) ?? null;
  plugin.app.saveLocalStorage = (key, value) => storage.set(key, value);
  plugin.data = data;
  await plugin.onload();
  return plugin;
}
function testWindow(html) {
  const { window: w } = new JSDOM(html, { pretendToBeVisual: true });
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
  return w;
}
test("archive integrity and clean offline boot twice with stubbed Obsidian APIs", async () => {
  assert.equal(manifest.id, "bible-peek");
  assert.equal(manifest.isDesktopOnly, false);
  assert.equal(
    manifest.version,
    JSON.parse(readFileSync("package.json")).version,
  );
  const entries = readArchive();
  verifyContents(entries);
  const bundle = Buffer.from(entries[prefix + "main.js"]).toString("utf8");
  const file = "test-vault/示例笔记.md";
  const before = readFileSync(file);
  const w = testWindow("<main>【创11:30-12:3】、【诗119:1-176】</main>");
  const doc = w.document;
  const main = doc.querySelector("main"),
    html = main.innerHTML;
  let saved;
  const device = new Map();
  let copied;
  Object.defineProperty(w.navigator, "clipboard", {
    value: {
      writeText: (s) => {
        copied = s;
      },
    },
  });
  for (let i = 0; i < 2; i++) {
    const plugin = await boot(bundle, device, false, saved);
    plugin.tab.containerEl = doc.createElement("div");
    plugin.tab.display();
    assert.equal(
      plugin.tab.containerEl.dropdown.enabled,
      i ? "passage" : "verse",
    );
    const children = [];
    plugin.post(main, {
      addChild(child) {
        children.push(child);
      },
    });
    const [cross, long] = main.querySelectorAll(".bp-ref");
    cross.click();
    if (!i) {
      const classic = doc.querySelector("dialog button:last-of-type");
      assert.equal(classic.textContent, "沿用旧版");
      classic.click();
    }
    assert.equal(doc.querySelector("dialog"), null);
    assert.equal(doc.querySelectorAll(".bp-body p").length, 6);
    doc.querySelector(".bp-copy").click();
    assert.ok(copied.startsWith(i ? "【创11:30-12:3】\n" : "【创11:30】 "));
    await plugin.tab.containerEl.dropdown.change("passage");
    saved = plugin.data;
    doc.querySelector(".bp-copy").click();
    assert.ok(copied.startsWith("【创11:30-12:3】\n"));
    doc.querySelector(".bp-pin").click();
    long.click();
    assert.equal(doc.querySelectorAll(".bp-popover").length, 2);
    plugin.app.workspace.activeLeaf = {
      getViewState: () => ({ state: { mode: "preview", file: "练习.md" } }),
    };
    plugin.events["layout-change"]();
    assert.equal(doc.querySelectorAll(".bp-popover").length, 0);
    cross.click();
    doc.querySelector(".bp-pin").click();
    long.click();
    plugin.events["file-open"]({ path: "另一篇.md" });
    assert.equal(doc.querySelectorAll(".bp-popover").length, 0);
    long.click();
    assert.equal(doc.querySelectorAll(".bp-body p").length, 176);
    const view = new EditorView({
      doc: "【创12:1】",
      parent: doc.body,
      extensions: [...Object.values(fields), plugin.extension],
    });
    assert.equal(view.dom.querySelector(".bp-ref").textContent, "【创12:1】");
    assert.ok(
      plugin.commands
        .get("show-at-cursor")
        .editorCheckCallback(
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

test("mobile archive: rapid reading clicks keep the temporary panel beside a pinned passage", async () => {
  const w = testWindow("<main>【创1:1】【来11:8】【约3:16】</main>");
  const d = w.document,
    root = d.querySelector("main");
  const plugin = await boot(
    Buffer.from(readArchive()[prefix + "main.js"]).toString(),
    new Map(),
    true,
  );
  const children = [];
  plugin.post(root, { addChild: (child) => children.push(child) });
  const [a, b, c] = root.querySelectorAll(".bp-ref");
  function click(anchor, time, detail = 1) {
    const event = new w.MouseEvent("click", { bubbles: true, detail });
    Object.defineProperty(event, "timeStamp", { value: time });
    anchor.dispatchEvent(event);
  }
  click(a, 0);
  d.querySelector("dialog button:last-of-type").click();
  const pinned = d.querySelector(".bp-mobile");
  click(a, 100, 2);
  assert.ok(pinned && pinned.isConnected);
  pinned.querySelector(".bp-pin").click();
  click(b, 200);
  const temporary = d.querySelector(".bp-mobile:not(.bp-pinned)");
  click(b, 300);
  assert.ok(temporary && temporary.isConnected);
  assert.equal(d.querySelectorAll(".bp-mobile").length, 2);
  click(c, 400);
  assert.equal(temporary.isConnected, false);
  assert.equal(c.getAttribute("aria-expanded"), "true");
  click(c, 1400);
  assert.equal(d.querySelectorAll(".bp-mobile").length, 1);
  assert.ok(pinned.isConnected);
  plugin.unload();
  for (const child of children) child.unload();
  w.close();
});

test("mobile archive: isolate reading double-click from edit and ignore compatibility clicks in Live Preview", async () => {
  const w = testWindow("<article>【创12:1】</article>");
  const d = w.document,
    article = d.querySelector("article");
  const plugin = await boot(
    Buffer.from(readArchive()[prefix + "main.js"]).toString(),
    new Map(),
    true,
  );
  const children = [];
  plugin.post(article, { addChild: (child) => children.push(child) });
  const view = new EditorView({
    doc: "【创12:1】",
    parent: d.body,
    extensions: [...Object.values(fields), plugin.extension],
  });
  try {
    const anchor = view.dom.querySelector(".bp-ref");
    anchor.addEventListener("mousedown", (e) => e.stopPropagation());
    for (const type of ["mousedown", "click"])
      anchor.dispatchEvent(
        new w.MouseEvent(type, { bubbles: true, detail: 1 }),
      );
    assert.equal(d.querySelector(".bp-popover"), null);
    let editing = false;
    article.addEventListener("dblclick", () => {
      editing = true;
    });
    const ref = article.querySelector(".bp-ref");
    for (const [type, detail] of [
      ["click", 1],
      ["click", 2],
      ["dblclick", 2],
    ])
      ref.dispatchEvent(
        new w.MouseEvent(type, { bubbles: true, cancelable: true, detail }),
      );
    assert.equal(editing, false);
    d.querySelector("dialog button:first-of-type").click();
    assert.equal(d.querySelectorAll(".bp-inline").length, 1);
    assert.equal(d.querySelectorAll(".bp-mobile").length, 1);
  } finally {
    view.destroy();
    plugin.unload();
    for (const child of children) child.unload();
    w.close();
  }
});

test("mobile switch: refresh live editors and reading fragments, persist only for this device", async () => {
  const bundle = Buffer.from(readArchive()[prefix + "main.js"]).toString(
    "utf8",
  );
  const w = testWindow("<main>【创12:1】</main><article>【来11:8】</article>");
  const doc = w.document,
    main = doc.querySelector("main"),
    other = doc.querySelector("article");
  const device = new Map();
  const plugin = await boot(bundle, device, true);
  const children = [];
  const ctx = { addChild: (child) => children.push(child) };
  plugin.post(main, ctx);
  const config = () => [...Object.values(fields), plugin.extension];
  const view = new EditorView({
    doc: "【创12:1】",
    parent: doc.body,
    extensions: config(),
  });
  plugin.app.workspace.updateOptions = () =>
    view.dispatch({ effects: StateEffect.reconfigure.of(config()) });
  const toggle = plugin.commands.get("toggle-preview").callback;
  const show = plugin.commands.get("show-at-cursor").editorCheckCallback;
  const editor = view.state.field(fields.editorInfoField).editor;
  const marks = () => doc.querySelectorAll(".bp-ref").length;
  assert.equal(marks(), 2);
  main.querySelector(".bp-ref").click();
  doc.querySelector("dialog button:last-of-type").click();
  assert.ok(doc.querySelector(".bp-popover"));
  toggle();
  assert.equal(doc.querySelector(".bp-popover"), null);
  plugin.post(other, ctx);
  assert.equal(marks(), 0);
  assert.equal(show(false, editor), false);
  assert.equal(device.get("bible-peek:enabled"), false);
  const restarted = await boot(bundle, device, true),
    independent = await boot(bundle, new Map(), true);
  assert.equal(restarted.extension.length, 0);
  assert.equal(independent.extension.length, 1);
  restarted.unload();
  independent.unload();
  plugin.tab.containerEl = doc.createElement("div");
  plugin.tab.display();
  assert.equal(plugin.tab.containerEl.toggle.enabled, false);
  plugin.tab.containerEl.toggle.change(true);
  assert.equal(marks(), 3);
  assert.ok(show(true, editor));
  function tap() {
    const anchor = view.dom.querySelector(".bp-ref");
    const finger = { clientX: 20, clientY: 20 };
    for (const type of ["touchstart", "touchend"]) {
      const event = new w.Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, {
        touches: type === "touchstart" ? [finger] : [],
        changedTouches: [finger],
      });
      anchor.dispatchEvent(event);
    }
  }
  tap();
  toggle();
  toggle();
  assert.equal(marks(), 3);
  tap();
  assert.equal(doc.querySelector(".bp-popover"), null);
  tap();
  assert.equal(doc.querySelectorAll(".bp-popover").length, 1);
  assert.equal(view.state.doc.toString(), "【创12:1】");
  plugin.unload();
  view.destroy();
  assert.equal(doc.querySelector(".bp-popover"), null);
  for (const child of children) child.unload();
  assert.equal(main.innerHTML, "【创12:1】");
  assert.equal(other.innerHTML, "【来11:8】");
  w.close();
});

test("mobile archive upgrades 0.1.2 copy settings and respects 0.2.0 local switch; shutdown clears both panels", async () => {
  const bundle = Buffer.from(readArchive()[prefix + "main.js"]).toString(
    "utf8",
  );
  const w = testWindow("<main>【创1:1-5】【约3:16】</main>");
  const d = w.document,
    root = d.querySelector("main");
  const device = new Map([["bible-peek:enabled", false]]);
  const plugin = await boot(bundle, device, true, { format: "passage" });
  const children = [];
  plugin.post(root, { addChild: (child) => children.push(child) });
  plugin.tab.containerEl = d.createElement("div");
  plugin.tab.display();
  const { toggle, dropdown } = plugin.tab.containerEl;
  assert.equal(toggle.enabled, false);
  assert.equal(dropdown.enabled, "passage");
  assert.equal(root.querySelector(".bp-ref"), null);
  toggle.change(true);
  const [a, b] = root.querySelectorAll(".bp-ref");
  a.click();
  const first = d.querySelector(".bp-mobile");
  first.querySelector(".bp-pin").click();
  const verses = first.querySelectorAll("p");
  verses[0].click();
  verses[2].click();
  b.click();
  assert.equal(d.querySelectorAll(".bp-mobile").length, 2);
  let copied = "";
  Object.defineProperty(w.navigator, "clipboard", {
    value: {
      writeText: (s) => {
        copied = s;
      },
    },
  });
  first.querySelector(".bp-copy").click();
  assert.equal(
    copied,
    "【创1:1,3】\n起初，神创造天地。\n神说：要有光，就有了光。",
  );
  await dropdown.change("verse");
  first.querySelector(".bp-copy").click();
  assert.equal(
    copied,
    "【创1:1】 起初，神创造天地。\n【创1:3】 神说：要有光，就有了光。",
  );
  assert.equal(plugin.data.format, "verse");
  assert.equal(device.get("bible-peek:enabled"), true);
  toggle.change(false);
  assert.equal(d.querySelectorAll(".bp-popover").length, 0);
  assert.equal(root.innerHTML, "【创1:1-5】【约3:16】");
  plugin.unload();
  for (const child of children) child.unload();
  w.close();
});
