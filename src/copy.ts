import type { PassageContext, Scope } from "./context";
import type { ContextOptions } from "./preferences";
import {
  chapterReference,
  formatCopy,
  type CopyFormat,
  type CopyContent,
} from "./scripture";

const scopes = {
  original: "原引用",
  chapter: "当前章节",
  loaded: "全部已加载",
  selected: "所选",
};
const contents = { both: "出处及正文", citation: "仅出处", text: "仅正文" };

export function copyText(
  ctx: PassageContext,
  scope: Scope,
  format: CopyFormat,
  content: CopyContent,
) {
  const source = scope === "original" ? ctx.ref : ctx.active;
  const chapters =
    scope === "chapter" && ctx.chapter
      ? [ctx.chapter]
      : scope === "original" && source.kind === "chapters"
        ? source.chapters
        : undefined;
  if (chapters && format === "passage" && content !== "text") {
    const cite = chapterReference(source.book, chapters).raw;
    if (content === "citation") return cite;
    return [cite, ...ctx.rows(scope).map((row) => row.text)].join("\n");
  }
  return formatCopy(source.book, ctx.rows(scope), format, content);
}

export function copyControls(
  box: HTMLElement,
  ctx: PassageContext,
  copy: HTMLButtonElement,
  format: () => CopyFormat,
  options: ContextOptions,
  save: () => void,
) {
  const doc = box.ownerDocument;
  const quickScope = (): Scope => {
    if (ctx.selected.size) return "selected";
    const whole = ctx.active.kind === "chapters";
    const scope = whole
      ? (options.chapterScope ?? "chapter")
      : options.copy.scope;
    if (
      scope === "selected" ||
      (scope === "original" && ctx.ref.kind === "book")
    )
      return whole
        ? "chapter"
        : ctx.ref.kind === "book"
          ? "loaded"
          : "original";
    return scope;
  };
  let revision = 0;
  function update() {
    revision++;
    const scope = quickScope();
    copy.disabled = more.disabled = !ctx.chapter;
    copy.textContent = ctx.selected.size
      ? "复制所选（" + ctx.selected.size + "）"
      : scope === "chapter"
        ? "复制当前章"
        : (ctx.extended || !ctx.atOrigin) && scope === "original"
          ? "复制原引用"
          : "复制全部";
    copy.title = scopes[scope] + " · " + contents[options.copy.content];
  }
  async function write(scope: Scope, content: CopyContent) {
    const text = copyText(ctx, scope, format(), content);
    if (!text) return;
    const id = ++revision;
    try {
      await doc.defaultView!.navigator.clipboard.writeText(text);
      if (id !== revision) return;
      copy.textContent = "已复制";
      doc.defaultView!.setTimeout(() => {
        if (id === revision) update();
      }, 1300);
    } catch {
      if (id === revision) copy.textContent = "请手动复制";
    }
  }
  copy.onclick = () => write(quickScope(), options.copy.content);

  const more = doc.createElement("button");
  more.className = "bp-more";
  more.textContent = "▾";
  more.title = "高级复制";
  more.setAttribute("aria-label", more.title);
  more.setAttribute("aria-expanded", "false");
  copy.after(more);
  more.onclick = () => {
    const menu = doc.createElement("div");
    menu.className = "bp-copy-menu";
    menu.setAttribute("role", "group");
    menu.setAttribute("aria-label", "高级复制");
    function select<T extends string>(
      name: string,
      items: Record<T, string>,
      current: T,
    ) {
      const label = doc.createElement("label");
      const el = doc.createElement("select");
      for (const key of Object.keys(items) as T[]) {
        const option = doc.createElement("option");
        option.value = key;
        option.textContent = items[key];
        option.disabled =
          (key === "selected" && !ctx.selected.size) ||
          (key === "original" && ctx.ref.kind === "book");
        el.append(option);
      }
      el.value = current;
      label.append(name, el);
      menu.append(label);
      return el;
    }
    const scope = select<Scope>("复制范围", scopes, quickScope());
    const content = select<CopyContent>(
      "复制内容",
      contents,
      options.copy.content,
    );
    const actions = doc.createElement("div");
    menu.append(actions);
    function close() {
      menu.remove();
      for (const el of box.children) (el as HTMLElement).inert = false;
      more.setAttribute("aria-expanded", "false");
      more.focus({ preventScroll: true });
    }
    function action(name: string, run: () => void) {
      const b = doc.createElement("button");
      b.textContent = name;
      b.onclick = () => {
        close();
        run();
      };
      actions.append(b);
    }
    action(
      "复制",
      () => void write(scope.value as Scope, content.value as CopyContent),
    );
    action("保存为默认", () => {
      const whole = ctx.active.kind === "chapters";
      if (whole) options.chapterScope = scope.value as Scope;
      options.copy = {
        scope: whole ? options.copy.scope : (scope.value as Scope),
        content: content.value as CopyContent,
      };
      save();
      for (const button of doc.querySelectorAll(".bp-panel .bp-copy"))
        button.dispatchEvent(new doc.defaultView!.Event("bp-default-change"));
      update();
    });
    action("取消", () => {});
    menu.onkeydown = (e) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    more.setAttribute("aria-expanded", "true");
    for (const el of box.children) (el as HTMLElement).inert = true;
    box.append(menu);
    scope.focus({ preventScroll: true });
  };
  copy.addEventListener("bp-default-change", update);
  return update;
}
