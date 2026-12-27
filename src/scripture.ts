import data from "../data/bible.json";

export type Book = keyof typeof data.books;
type Point = { chapter: number; verse: number };
type Passage = { start: Point; end: Point };
export type ScriptureReference = {
  book: Book;
  raw: string;
  title: string;
} & (
  | { kind: "book" }
  | { kind: "chapters"; chapters: number[] }
  | { kind: "verses"; ranges: Passage[] }
);
export const books = data.books;
export const bookIds = Object.keys(books) as Book[];
export type Verse = {
  chapter: number;
  first: number;
  last: number;
  endChapter: number;
  text: string;
};
const aliases = new Map<string, Book>();
for (const id of bookIds) {
  const b = data.books[id];
  for (const label of [b.name, ...b.short]) aliases.set(label, id);
}
const omitted = new Set(data.omitted);
export function valid(id: Book, p: Point) {
  return (
    p.verse <= data.books[id].lengths[p.chapter - 1] &&
    !omitted.has(id + " " + p.chapter + ":" + p.verse)
  );
}
const names = [...aliases.keys()].sort((a, b) => b.length - a.length);
const chinese = new Map<string, number>();
const digits = "零一二三四五六七八九";
for (let n = 1; n <= 150; n++) {
  const tens = Math.floor(n / 10) % 10,
    ones = n % 10;
  const name =
    (n >= 100 ? "一百" : "") +
    (tens ? (n >= 20 ? digits[tens] : "") + "十" : n > 100 ? "零" : "") +
    (ones ? digits[ones] : "");
  chinese.set(name, n);
}
function chapterNumber(token: string) {
  const match = /^第?([1-9]\d{0,2}|[一二三四五六七八九十百零]+)(章|篇)?$/.exec(
    token,
  );
  if (!match) return 0;
  const value = Number(match[1]);
  return value || (match[2] && chinese.get(match[1])) || 0;
}
export function chapterTitle(book: Book, ch: number) {
  return books[book].name + " 第" + ch + (book === "PSA" ? "篇" : "章");
}
export function chapterReference(
  book: Book,
  chapters: number[],
): ScriptureReference {
  return {
    kind: "chapters",
    book,
    chapters,
    raw: "【" + books[book].short[0] + chapters.join(",") + "】",
    title: chapterTitle(book, chapters[0]),
  };
}

export function parse(raw: string): ScriptureReference | null {
  const match = /^【([^【】\r\n]+)】$/u.exec(raw);
  if (!match) return null;
  const value = match[1].replace(/^[ \t　]+|[ \t　]+$/g, "");
  for (const name of names) {
    if (!value.startsWith(name)) continue;
    const book = aliases.get(name)!;
    const tail = value.slice(name.length);
    if (!tail) return { kind: "book", book, raw, title: books[book].name };
    if (/\d[ \t　]+\d/.test(tail)) return null;
    const parts = tail
      .replace(/[ \t　]/g, "")
      .replace(/：/g, ":")
      .replace(/[—–－~～]/g, "-")
      .split(/[,，、]/);
    if (tail.includes(":") || tail.includes("："))
      return parseVerses(raw, book, parts);
    const chapters = new Set<number>();
    for (const part of parts) {
      const pair = part.split("-");
      const first = chapterNumber(pair[0]);
      const last = pair.length === 1 ? first : chapterNumber(pair[1]);
      if (
        pair.length > 2 ||
        !first ||
        last < first ||
        last > books[book].lengths.length
      )
        return null;
      for (let ch = first; ch <= last; ch++) chapters.add(ch);
    }
    return { ...chapterReference(book, [...chapters]), raw };
  }
  return null;
}
export function parseLocation(input: string, book: Book) {
  const value = input.trim();
  if (!value) return null;
  if (value.startsWith("【")) return parse(value);
  const prefix = /^[第0-9一二三四五六七八九十百]/.test(value)
    ? books[book].name
    : "";
  return parse("【" + prefix + value + "】");
}
function parseVerses(
  raw: string,
  book: Book,
  parts: string[],
): ScriptureReference | null {
  const ranges: Passage[] = [];
  let chapter = 0;
  for (const part of parts) {
    const m =
      /^(?:([1-9]\d{0,2}):)?([1-9]\d{0,2})(?:-(?:([1-9]\d{0,2}):)?([1-9]\d{0,2}))?$/.exec(
        part,
      );
    if (!m || (!chapter && !m[1])) return null;
    const start: Point = { chapter: m[1] ? +m[1] : chapter, verse: +m[2] };
    const end: Point = {
      chapter: m[3] ? +m[3] : start.chapter,
      verse: +(m[4] || m[2]),
    };
    if (
      !valid(book, start) ||
      !valid(book, end) ||
      start.chapter > end.chapter ||
      (start.chapter === end.chapter && start.verse > end.verse)
    )
      return null;
    ranges.push({ start, end });
    chapter = end.chapter;
  }
  return {
    book,
    raw,
    kind: "verses",
    ranges,
    title: data.books[book].name + " " + parts.join(","),
  };
}
export function* references(line: string) {
  for (const m of line.matchAll(/【[^【】\r\n]+】/g)) {
    const ref = parse(m[0]);
    if (ref) yield { from: m.index!, to: m.index! + m[0].length, ref };
  }
}
// Book offsets count readable rows. Only decode the chapters actually visited.
class BookIndex {
  private chapters = new Map<number, Verse[]>();
  private ordered: Verse[] = [];
  readonly positions = new Map<Verse, number>();
  private chunks;
  readonly size;
  constructor(private id: Book) {
    this.chunks = books[id].chunks;
    const last = this.chunks.at(-1)!;
    this.size = last.first + last.count;
  }
  chapter(ch: number): Verse[] {
    const cached = this.chapters.get(ch);
    if (cached) return cached;
    const { first: offset, carry, rows } = this.chunks[ch - 1];
    const verses: Verse[] = [];
    if (carry) {
      const prev = this.at(offset - 1);
      for (let v = 1; v <= prev.last; v++) verses[v] = prev;
    }
    const records: [number, number, number, string, number?][] =
      JSON.parse(rows);
    let pos = offset;
    for (const [chapter, first, last, text, endChapter = chapter] of records) {
      const row = { chapter, first, last, text, endChapter };
      this.positions.set(row, pos);
      this.ordered[pos++] = row;
      const end = ch === endChapter ? last : books[this.id].lengths[ch - 1];
      for (let v = first; v <= end; v++) verses[v] = row;
    }
    this.chapters.set(ch, verses);
    return verses;
  }
  at(pos: number) {
    if (!this.ordered[pos]) {
      const ch =
        this.chunks.findIndex((chunk) => pos < chunk.first + chunk.count) + 1;
      this.chapter(ch);
    }
    return this.ordered[pos];
  }
}
const cache = new Map<Book, BookIndex>();
export function index(id: Book) {
  let book = cache.get(id);
  if (!book) {
    book = new BookIndex(id);
    cache.set(id, book);
  }
  return book;
}
export function passages(ref: ScriptureReference): Passage[] {
  if (ref.kind === "book") return [];
  if (ref.kind === "verses") return ref.ranges;
  return ref.chapters.map((chapter) => ({
    start: { chapter, verse: 1 },
    end: { chapter, verse: books[ref.book].lengths[chapter - 1] },
  }));
}
export function lookup(ref: ScriptureReference) {
  const book = index(ref.book);
  const rows = new Set<Verse>(),
    gaps = new Set<string>();
  for (const { start, end } of passages(ref)) {
    for (let ch = start.chapter; ch <= end.chapter; ch++) {
      const chapter = book.chapter(ch);
      const last =
        ch === end.chapter ? end.verse : books[ref.book].lengths[ch - 1];
      for (let v = ch === start.chapter ? start.verse : 1; v <= last; v++) {
        const row = chapter[v];
        if (row) rows.add(row);
        else gaps.add(ch + ":" + v);
      }
    }
  }
  return { rows: [...rows], gaps: [...gaps] };
}
export function label(row: Verse) {
  if (row.chapter !== row.endChapter)
    return (
      row.chapter + ":" + row.first + "–" + row.endChapter + ":" + row.last
    );
  return (
    row.chapter +
    ":" +
    row.first +
    (row.first === row.last ? "" : "–" + row.last)
  );
}

export type CopyContent = "both" | "citation" | "text";
export type CopyFormat = "verse" | "passage";

// Use the displayed rows as the source of truth, including merged verses.
// Compact only consecutive rows, never gaps or a user-specified reverse order.
export function formatCopy(
  book: Book,
  rows: Verse[],
  format: CopyFormat,
  content: CopyContent = "both",
): string {
  if (!rows.length) return "";
  if (content === "text") return rows.map((r) => r.text).join("\n");
  const short = data.books[book].short[0];
  const cite = (s: string) => "【" + short + s + "】";
  if (format === "verse" || rows.length < 2)
    return rows
      .map(
        (row) =>
          cite(label(row).replace("–", "-")) +
          (content === "both" ? " " + row.text : ""),
      )
      .join("\n");
  const parts: string[] = [];
  let chapter = 0;
  for (let i = 0; i < rows.length; i++) {
    const first = rows[i];
    let last = first;
    while (i + 1 < rows.length) {
      const next = rows[i + 1];
      const adjacent =
        next.chapter === last.endChapter
          ? next.first === last.last + 1
          : next.chapter === last.endChapter + 1 &&
            next.first === 1 &&
            last.last === data.books[book].lengths[last.endChapter - 1];
      if (!adjacent) break;
      last = rows[++i];
    }
    let range =
      (first.chapter === chapter ? "" : first.chapter + ":") + first.first;
    if (first.chapter !== last.endChapter)
      range += "-" + last.endChapter + ":" + last.last;
    else if (first.first !== last.last) range += "-" + last.last;
    parts.push(range);
    chapter = last.endChapter;
  }
  if (content === "citation") return cite(parts.join(","));
  return [cite(parts.join(",")), ...rows.map((r) => r.text)].join("\n");
}
