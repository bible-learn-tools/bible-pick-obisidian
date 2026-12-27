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
  open: (ref: ScriptureReference) => void,
  cancel: () => void,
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
  for (const id of bookIds) book.append(option(id, books[id].name));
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
    verse.replaceChildren(option("", "整" + (id === "PSA" ? "篇" : "章")));
    for (let i = 1; i <= books[id].lengths[ch - 1]; i++) {
      const item = option(String(i), "第 " + i + " 节");
      item.disabled = !valid(id, { chapter: ch, verse: i });
      if (item.disabled) item.textContent += "（无独立正文）";
      verse.append(item);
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
    grid.replaceChildren();
    books[id].lengths.forEach((_, i) => {
      const b = button(String(i + 1), () => choose(i + 1));
      b.setAttribute(
        "aria-label",
        "第 " + (i + 1) + (id === "PSA" ? " 篇" : " 章"),
      );
      grid.append(b);
    });
    choose(n);
    grid.scrollTop = 0;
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
  line.append(input, button("定位", locate));
  actions.append(book, verse, go, button("取消", cancel));
  root.append(line, error, actions, grid);
  list(id, ch);
  return root;
}
