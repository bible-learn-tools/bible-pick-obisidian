import data from "../data/bible.json";

type Book = keyof typeof data.books;
type Point = { chapter: number; verse: number };
type Passage = { start: Point; end: Point };
export interface ScriptureReference {
  book: Book;
  raw: string;
  ranges: Passage[];
  title: string;
}
export type Verse = {
  chapter: number;
  first: number;
  last: number;
  endChapter: number;
  text: string;
};
const aliases = new Map<string, Book>();
for (const id of Object.keys(data.books) as Book[]) {
  const b = data.books[id];
  for (const label of [b.name, ...b.short]) aliases.set(label, id);
}
const omitted = new Set(data.omitted);
function valid(id: Book, p: Point) {
  return (
    p.verse <= data.books[id].lengths[p.chapter - 1] &&
    !omitted.has(id + " " + p.chapter + ":" + p.verse)
  );
}
export function parse(raw: string): ScriptureReference | null {
  const match =
    /^【[ \t　]*([\u3400-\u9fff]+)[ \t　]*([0-9][0-9:：,，、—–－~～\- \t　]*)】$/u.exec(
      raw,
    );
  if (!match || /\d[ \t　]+\d/.test(match[2])) return null;
  const book = aliases.get(match[1]);
  if (!book) return null;
  const parts = match[2]
    .replace(/[ \t　]/g, "")
    .replace(/：/g, ":")
    .replace(/[—–－~～]/g, "-")
    .split(/[,，、]/);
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
// Do not parse all 66 books on startup. Each verse in a merged row points to the same object.
interface BookIndex {
  chapters: Verse[][];
  ordered: Verse[];
  positions: Map<Verse, number>;
}
const cache = new Map<Book, BookIndex>();
export function index(id: Book) {
  const cached = cache.get(id);
  if (cached) return cached;
  const chapters: Verse[][] = [];
  const ordered: Verse[] = [];
  const positions = new Map<Verse, number>();
  const rows: [number, number, number, string, number?][] = JSON.parse(
    data.books[id].rows,
  );
  for (const [chapter, first, last, text, endChapter = chapter] of rows) {
    const row = { chapter, first, last, text, endChapter };
    positions.set(row, ordered.length);
    ordered.push(row);
    for (let ch = chapter; ch <= endChapter; ch++) {
      const verses = (chapters[ch] ??= []);
      const end = ch === endChapter ? last : data.books[id].lengths[ch - 1];
      for (let v = ch === chapter ? first : 1; v <= end; v++) verses[v] = row;
    }
  }
  const result = { chapters, ordered, positions };
  cache.set(id, result);
  return result;
}
export function lookup(ref: ScriptureReference) {
  const { chapters } = index(ref.book);
  const rows = new Set<Verse>(),
    gaps = new Set<string>();
  for (const { start, end } of ref.ranges) {
    for (let ch = start.chapter; ch <= end.chapter; ch++) {
      const last = ch === end.chapter ? end.verse : chapters[ch].length - 1;
      for (let v = ch === start.chapter ? start.verse : 1; v <= last; v++) {
        const row = chapters[ch][v];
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
