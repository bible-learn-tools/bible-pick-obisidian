import {
  books,
  chapterReference,
  passages,
  index,
  lookup,
  type Book,
  type ScriptureReference,
  type Verse,
} from "./scripture";

export type Scope = "chapter" | "original" | "loaded" | "selected";
type Interval = { from: number; to: number };

function merge(ranges: Interval[]) {
  const result: Interval[] = [];
  for (const range of ranges.sort((a, b) => a.from - b.from)) {
    const last = result.at(-1);
    if (last && range.from <= last.to + 1)
      last.to = Math.max(last.to, range.to);
    else result.push(range);
  }
  return result;
}

function snapshot(ref: ScriptureReference) {
  const result = lookup(ref);
  const book = index(ref.book);
  const ranges = passages(ref).map(({ start, end }) => ({
    from: book.positions.get(book.chapter(start.chapter)[start.verse])!,
    to: book.positions.get(book.chapter(end.chapter)[end.verse])!,
  }));
  return { ...result, ranges: merge(ranges) };
}

// A sequence is only a list of chapter numbers. Materialize one page at a time.
function page(ref: ScriptureReference, chapter?: number) {
  return ref.kind === "chapters"
    ? chapterReference(ref.book, [chapter ?? ref.chapters[0]])
    : ref;
}

export class PassageContext {
  readonly originals: Set<string>;
  private initial;
  // Reader jumps can leave a book temporarily. Copies still use only the active book.
  private readerChoices?: Map<Book, Map<string, Verse>>;
  private readonly originSelection = new Map<string, Verse>();
  selected = this.originSelection;
  private sequence: ScriptureReference;
  active: ScriptureReference;
  private base;
  current;

  constructor(
    readonly ref: ScriptureReference,
    before = 0,
    after = 0,
  ) {
    this.sequence = ref;
    this.active = page(ref);
    this.current = this.base = snapshot(this.active);
    this.originals = new Set(this.current.rows.map((row) => this.key(row)));
    if (ref.kind === "verses" && (before || after)) this.extend(before, after);
    this.initial = this.current;
  }

  fork(range: boolean) {
    const next = new PassageContext(this.ref);
    next.navigate(this.sequence, this.chapter);
    // Snapshots are replaced, never mutated by navigation or extension.
    if (range) {
      next.initial = this.initial;
      next.current = this.current;
    }
    return next;
  }
  inheritChoices(source?: PassageContext) {
    const choices = (this.readerChoices = new Map<Book, Map<string, Verse>>());
    if (source?.readerChoices) {
      for (const [book, rows] of source.readerChoices)
        choices.set(book, new Map(rows));
    } else if (source) {
      choices.set(source.active.book, new Map(source.selected));
    }
    this.selected = this.bookChoices(this.active.book);
  }
  private bookChoices(book: Book) {
    const choices = this.readerChoices!;
    if (!choices.has(book)) choices.set(book, new Map());
    return choices.get(book)!;
  }

  get chapter() {
    const ref = this.active;
    if (ref.kind === "book") return 0;
    return ref.kind === "chapters"
      ? ref.chapters[0]
      : ref.ranges[0].start.chapter;
  }
  get atOrigin() {
    return (
      this.sequence === this.ref &&
      (this.ref.kind !== "chapters" || this.chapter === this.ref.chapters[0])
    );
  }
  neighbor(step: -1 | 1) {
    const seq = this.sequence;
    if (seq.kind !== "chapters") return;
    if (seq.chapters.length > 1)
      return seq.chapters[seq.chapters.indexOf(this.chapter) + step];
    const ch = this.chapter + step;
    if (ch > 0 && ch <= books[seq.book].lengths.length) return ch;
  }
  turn(step: -1 | 1) {
    const ch = this.neighbor(step);
    if (ch) this.navigate(this.sequence, ch);
  }
  navigate(ref: ScriptureReference, chapter?: number) {
    if (ref.book !== this.active.book) {
      // Never mix selected rows from different books in one copy operation.
      this.selected = this.readerChoices
        ? this.bookChoices(ref.book)
        : ref.book === this.ref.book
          ? this.originSelection
          : new Map();
    }
    this.sequence = ref;
    this.active = page(ref, chapter);
    this.current = this.base = snapshot(this.active);
    if (this.atOrigin) this.current = this.initial;
  }
  returnToOrigin() {
    this.navigate(this.ref);
  }
  key(row: Verse) {
    return `${this.active.book}:${row.chapter}:${row.first}-${row.endChapter}:${row.last}`;
  }
  get extended() {
    return this.current.rows.length > this.base.rows.length;
  }
  get canPrepend() {
    return this.current.ranges.some((r) => r.from > 0);
  }
  get canAppend() {
    const limit = index(this.active.book).size - 1;
    return this.current.ranges.some((r) => r.to < limit);
  }
  extend(before: number, after: number) {
    const book = index(this.active.book);
    const ranges = merge(
      this.current.ranges.map(({ from, to }) => ({
        from: Math.max(0, from - before),
        to: Math.min(book.size - 1, to + after),
      })),
    );
    const result = lookup({
      ...this.active,
      kind: "verses",
      ranges: ranges.map(({ from, to }) => {
        const first = book.at(from),
          last = book.at(to);
        return {
          start: { chapter: first.chapter, verse: first.first },
          end: { chapter: last.endChapter, verse: last.last },
        };
      }),
    });
    if (result.rows.length > this.current.rows.length)
      this.current = { ...result, ranges };
  }
  reset() {
    this.current = this.atOrigin ? this.initial : this.base;
  }
  toggle(row: Verse) {
    const key = this.key(row);
    if (!this.selected.delete(key)) this.selected.set(key, row);
  }
  rows(scope: Scope) {
    if (scope === "original") return lookup(this.ref).rows;
    if (scope === "chapter")
      return this.chapter
        ? lookup(chapterReference(this.active.book, [this.chapter])).rows
        : [];
    if (scope === "loaded") return this.current.rows;
    if (
      this.atOrigin &&
      !this.extended &&
      [...this.selected.keys()].every((k) => this.originals.has(k))
    ) {
      return this.base.rows.filter((r) => this.selected.has(this.key(r)));
    }
    const { positions } = index(this.active.book);
    return [...this.selected.values()].sort(
      (a, b) => positions.get(a)! - positions.get(b)!,
    );
  }
}
