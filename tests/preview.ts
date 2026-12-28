import {
  Plugin,
  TestWorkspace,
  editorInfoField,
  editorLivePreviewField,
} from "./obsidian";
import { Reader } from "../src/reader";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { decorateReading } from "../src/reading";
import { editorSupport } from "../src/editor";
import { Popover } from "../src/popover";
import { readContext, type Display } from "../src/preferences";
const mobile = location.search === "?mobile";
const options = readContext();
const auto = document.querySelector<HTMLInputElement>("#auto")!;
auto.onchange = () => {
  options.automatic = auto.checked;
};
const pop = new Popover(
  mobile,
  () =>
    document.querySelector("select")!.value === "passage" ? "passage" : "verse",
  options,
);
const workspace = new TestWorkspace(
  document.querySelector(".workspace-leaf-content")!,
);
const mock = new Plugin();
mock.app = {
  workspace,
  loadLocalStorage: (key: string) =>
    JSON.parse(localStorage.getItem(key) ?? "null"),
  saveLocalStorage: (key: string, data: unknown) =>
    localStorage.setItem(key, JSON.stringify(data)),
};
new Reader(mock as any, pop);
workspace.on("active-leaf-change", () =>
  pop.cover(workspace.activeLeaf !== workspace.note),
);
const display: Display = (view, show) =>
  show(
    document.querySelector<HTMLSelectElement>("#" + view)!.value === "inline"
      ? "inline"
      : "popup",
  );
decorateReading(document.querySelector("article")!, pop, display);
const support = editorSupport(pop, display);
const view = new EditorView({
  parent: document.querySelector("main")!,
  extensions: [
    markdown(),
    editorInfoField,
    editorLivePreviewField,
    support.extension,
    EditorView.lineWrapping,
  ],
  doc: "神让亚伯兰离开什么？【创12:1】 对照【来11:8】\n跨章【创11:30-12:3】 和长篇【诗119:1-176】\n整章【创12】 【诗篇第二十三篇】 【创1,3,5】 【约三】 【约3】 【犹】 【诗篇】\n不命中【创12:21】与 `【约3:16】`。",
});
const button = (id: string) =>
  document.querySelector<HTMLButtonElement>("#" + id)!;
button("theme").onclick = () => document.body.classList.toggle("dark");
button("collapse").onclick = () => {
  support.collapse();
  for (const close of document.querySelectorAll<HTMLButtonElement>(
    "article .bp-inline .bp-close",
  ))
    close.click();
};
for (const id of ["reading", "editor"]) {
  document.getElementById(id)!.onchange = () => {
    pop.close();
    button("collapse").click();
  };
}
button("mode").textContent = mobile ? "切换到桌面端" : "切换到移动端";
button("mode").onclick = () => (location.search = mobile ? "" : "?mobile");
if (mobile) {
  const pane = document.querySelector(".workspace-leaf-content")!;
  pane.classList.add("narrow");
  button("width").hidden = false;
  button("width").onclick = () => {
    const narrow = pane.classList.toggle("narrow");
    button("width").textContent = narrow ? "切换到宽屏" : "切换到窄屏";
  };
  document.querySelector<HTMLElement>("#simulation")!.hidden = false;
  // Run through the real touch handlers with a native focus change between taps.
  function simulate(index: number, editing: boolean) {
    if (editing) view.focus();
    const anchor = view.dom.querySelectorAll<HTMLElement>(".bp-ref")[index];
    const { left, top } = anchor.getBoundingClientRect();
    const finger = { clientX: left + 2, clientY: top + 2 };
    for (let i = 0; i < 2; i++) {
      for (const type of ["touchstart", "touchend"]) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, {
          touches: type === "touchstart" ? [finger] : [],
          changedTouches: [finger],
        });
        anchor.dispatchEvent(event);
      }
      if (i === 0) view.focus();
    }
    const title = document.querySelector(
      ".bp-popover:not(.bp-pinned) strong, main .bp-inline strong",
    )?.textContent;
    document.querySelector("output")!.textContent = title
      ? "已打开 " + title
      : view.hasFocus
        ? "编辑器保留焦点，未弹窗"
        : "未弹窗";
  }
  button("lookup").onclick = () => simulate(0, false);
  button("next").onclick = () => simulate(1, false);
  button("editing").onclick = () => simulate(0, true);
}
