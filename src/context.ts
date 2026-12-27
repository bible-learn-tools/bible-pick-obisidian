import {
  index,
  lookup,
  type ScriptureReference,
  type Verse,
} from "./scripture";

export type Scope = "original" | "loaded" | "selected";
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

// One instance per open occurrence. Book offsets are only for navigation,
// never selection or scroll identity. Range snapshots are replaced, not mutated.
export class PassageContext {
  readonly original;
  readonly originals: Set<string>;
  readonly selected = new Map<string, Verse>();
  private readonly book;
  private readonly initial;
  current;

  constructor(
    readonly ref: ScriptureReference,
    before = 0,
    after = 0,
  ) {
    this.book = index(ref.book);
    this.original = lookup(ref);
    this.originals = new Set(this.original.rows.map((row) => this.key(row)));
    const { chapters, positions } = this.book;
    const ranges = ref.ranges.map(({ start, end }) => ({
      from: positions.get(chapters[start.chapter][start.verse])!,
      to: positions.get(chapters[end.chapter][end.verse])!,
    }));
    this.current = { ...this.original, ranges: merge(ranges) };
    if (before || after) this.extend(before, after);
    this.initial = this.current;
  }

  key(row: Verse) {
    return `${this.ref.book}:${row.chapter}:${row.first}-${row.endChapter}:${row.last}`;
  }
  get extended() {
    return this.current.rows.length > this.original.rows.length;
  }
  get canPrepend() {
    return this.current.ranges.some((r) => r.from > 0);
  }
  get canAppend() {
    return this.current.ranges.some((r) => r.to < this.book.ordered.length - 1);
  }

  extend(before: number, after: number) {
    const { ordered } = this.book;
    const ranges = merge(
      this.current.ranges.map(({ from, to }) => ({
        from: Math.max(0, from - before),
        to: Math.min(ordered.length - 1, to + after),
      })),
    );
    // Reuse the chapter lookup for missing-verse notices, including at a join.
    const result = lookup({
      ...this.ref,
      ranges: ranges.map(({ from, to }) => ({
        start: { chapter: ordered[from].chapter, verse: ordered[from].first },
        end: { chapter: ordered[to].endChapter, verse: ordered[to].last },
      })),
    });
    if (result.rows.length > this.current.rows.length)
      this.current = { ...result, ranges };
  }

  reset() {
    this.current = this.initial;
  }

  toggle(row: Verse) {
    const key = this.key(row);
    if (!this.selected.delete(key)) this.selected.set(key, row);
  }

  rows(scope: Scope) {
    if (scope === "original") return this.original.rows;
    if (scope === "loaded") return this.current.rows;
    // Even after reset, keep the order of the expanded passage for hidden rows.
    if (
      !this.extended &&
      [...this.selected.keys()].every((k) => this.originals.has(k))
    )
      return this.original.rows.filter((r) => this.selected.has(this.key(r)));
    const { positions } = this.book;
    return [...this.selected.values()].sort(
      (a, b) => positions.get(a)! - positions.get(b)!,
    );
  }
}
