import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { editorInfoField, editorLivePreviewField } from "./obsidian";
import { decorateReading } from "../src/reading";
import { editorSupport } from "../src/editor";
import { Popover } from "../src/popover";
const pop = new Popover(() =>
  document.querySelector("select")!.value === "passage" ? "passage" : "verse",
);
decorateReading(document.querySelector("article")!, pop);
new EditorView({
  parent: document.querySelector("main")!,
  extensions: [
    markdown(),
    editorInfoField,
    editorLivePreviewField,
    editorSupport(pop).extension,
    EditorView.lineWrapping,
  ],
  doc: "神让亚伯兰离开什么？【创12:1】 对照【来11:8】\n跨章【创11:30-12:3】 和长篇【诗119:1-176】\n不命中【创12:21】与 `【约3:16】`。",
});
document.querySelector("button")!.onclick = () =>
  document.body.classList.toggle("dark");
