import type { ReaderOptions, Point } from "./reader-options";
import {
  bookIds,
  books,
  chapterReference,
  parse,
  parseLocation,
  valid,
  type Book,
  type ScriptureReference,
} from "./scripture";

// The picker only needs the chapter lengths, never the book's text.
export function picker(
  doc: Document,
  initial: Book,
  chapter: number,
  open: (ref: ScriptureReference, point?: Point) => void,
  cancel: () => void,
  prefs?: ReaderOptions,
  reader = false,
  currentVerse?: number,
) {
  const root = doc.createElement("div");
  root.className = "bp-picker";
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "选择经文");
  const line = doc.createElement("div");
  const input = doc.createElement("input");
  input.type = "text";
  input.placeholder = "卷名、章号或出处，如 创12:3";
  input.setAttribute("aria-label", "输入出处");
  input.autocomplete = "off";
  const error = doc.createElement("small");
  error.setAttribute("role", "status");
  const button = (name: string, run: () => void) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = name;
    b.onclick = run;
    return b;
  };
  const select = (label: string) => {
    const el = doc.createElement("select");
    el.setAttribute("aria-label", label);
    return el;
  };
  const book = select("书卷"),
    verse = select("经节");
  const option = (value: string, text: string) => {
    const el = doc.createElement("option");
    el.value = value;
    el.textContent = text;
    return el;
  };
  const name = (id: Book) =>
    prefs?.short ? books[id].short[0] : books[id].name;
  const volumes = doc.createElement("div");
  volumes.className = "bp-books";
  const verses = doc.createElement("div");
  verses.className = "bp-verses";
  for (const id of bookIds) {
    book.append(option(id, name(id)));
    volumes.append(button(name(id), () => list(id)));
  }
  const grid = doc.createElement("div");
  grid.className = "bp-chapters";
  const actions = doc.createElement("div");
  let id = initial,
    ch = chapter || 1;
  const go = button("查看整章", () => {
    if (!verse.value) return open(chapterReference(id, [ch]));
    const ref = parse("【" + books[id].name + ch + ":" + verse.value + "】");
    if (ref) open(ref);
  });
  go.className = "bp-go";
  function choose(n: number) {
    ch = n;
    error.textContent = input.value = "";
    for (const el of grid.children)
      el.setAttribute("aria-pressed", String(el.textContent === String(ch)));
    verses.replaceChildren(
      button("整章", () => open(chapterReference(id, [ch]))),
    );
    verse.replaceChildren(option("", "整" + (id === "PSA" ? "篇" : "章")));
    for (let i = 1; i <= books[id].lengths[ch - 1]; i++) {
      const item = option(String(i), "第 " + i + " 节");
      item.disabled = !valid(id, { chapter: ch, verse: i });
      if (item.disabled) item.textContent += "（无独立正文）";
      verse.append(item);
      const b = button(String(i), () => {
        verse.value = String(i);
        go.click();
      });
      b.disabled = item.disabled;
      b.title = item.textContent!;
      b.setAttribute(
        "aria-pressed",
        String(id === initial && ch === chapter && i === currentVerse),
      );
      verses.append(b);
    }
    updateAction();
  }
  function updateAction() {
    go.textContent = verse.value
      ? "查看第 " + verse.value + " 节"
      : "查看第 " + ch + (id === "PSA" ? " 篇" : " 章");
  }
  function list(next: Book, n = 1) {
    book.value = id = next;
    root.dataset.step = "chapter";
    Array.from(volumes.children).forEach((b, i) =>
      b.setAttribute("aria-pressed", String(bookIds[i] === next)),
    );
    grid.replaceChildren();
    books[id].lengths.forEach((_, i) => {
      const b = button(String(i + 1), () => {
        choose(i + 1);
        if (prefs?.direct) go.click();
        else {
          root.dataset.step = "verse";
          center();
        }
      });
      b.setAttribute(
        "aria-label",
        "第 " + (i + 1) + (id === "PSA" ? " 篇" : " 章"),
      );
      grid.append(b);
    });
    choose(n);
    grid.scrollTop = verses.scrollTop = 0;
    center();
  }
  function locate() {
    const ref = parseLocation(input.value, id);
    if (!ref) {
      error.textContent = "请检查卷名和章节范围";
      return;
    }
    if (ref.kind === "book") list(ref.book);
    else open(ref);
  }
  book.onchange = () => list(book.value as Book);
  verse.onchange = updateAction;
  root.onkeydown = (e) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    } else if (e.key === "Enter" && e.target === input) {
      e.preventDefault();
      locate();
    }
  };
  function center() {
    for (const col of [volumes, grid, verses]) {
      const item = col.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (item && col.clientHeight)
        col.scrollTop +=
          item.getBoundingClientRect().top -
          col.getBoundingClientRect().top -
          col.clientHeight / 2;
    }
  }
  const Observer = doc.defaultView?.ResizeObserver;
  if (Observer) {
    const observer = new Observer(center);
    for (const col of [volumes, grid, verses]) observer.observe(col);
    root.addEventListener("bp-dispose", () => observer.disconnect(), {
      once: true,
    });
  }
  line.append(input, button("定位", locate));
  if (prefs?.record && prefs.recent.length) {
    const recent = select("最近阅读");
    recent.append(option("", "最近阅读"));
    for (const raw of prefs.recent) {
      const ref = parse(raw)!;
      if (ref.kind === "chapters")
        recent.append(option(raw, name(ref.book) + " " + ref.chapters[0]));
    }
    recent.onchange = () => {
      if (recent.value && prefs.record && prefs.recent.includes(recent.value))
        open(parse(recent.value)!);
      else recent.value = "";
    };
    line.append(recent);
  }
  if (reader && prefs?.last) {
    const { raw, point } = prefs.last;
    const resume = button("上次位置", () => open(parse(raw)!, point));
    resume.title = raw;
    line.append(resume);
  }
  const again = button("重选章", () => {
    root.dataset.step = "chapter";
    center();
  });
  again.className = "bp-repick";
  actions.className = "bp-pick-actions";
  actions.append(book, again, verse, go, button("取消", cancel));
  const columns = doc.createElement("div");
  columns.className = "bp-columns";
  columns.append(volumes, grid, verses);
  root.append(line, error, actions, columns);
  list(id, ch);
  return root;
}
