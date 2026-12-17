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
const cache = new Map<Book, Verse[][]>();
function index(id: Book) {
  const cached = cache.get(id);
  if (cached) return cached;
  const chapters: Verse[][] = [];
  const rows: [number, number, number, string][] = JSON.parse(
    data.books[id].rows,
  );
  for (const [chapter, first, last, text] of rows) {
    const row = { chapter, first, last, text };
    const verses = (chapters[chapter] ??= []);
    for (let v = first; v <= last; v++) verses[v] = row;
  }
  cache.set(id, chapters);
  return chapters;
}
export function lookup(ref: ScriptureReference) {
  const chapters = index(ref.book);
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
  return (
    row.chapter +
    ":" +
    row.first +
    (row.first === row.last ? "" : "–" + row.last)
  );
}
