import { readFileSync, writeFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const sha = (raw) => createHash("sha256").update(raw).digest("hex");
const file = "cuv-v1.0.0.zip";
const raw = readFileSync("data/" + file);
const digest =
  "db9a21b71fedfa807b33a6a0392805c23f57a99771fa9a9f71e99851e7127066";
assert.equal(sha(raw), digest, "CUV archive checksum mismatch");
const root = "bible-cuv-dataset-1.0.0/";
const archive = unzipSync(raw, {
  filter: ({ name }) =>
    name.includes("/data/books/") ||
    /\/(MANIFEST.json|DEVIATIONS.md|DATASET-LICENSE.md)$/.test(name),
});
const read = (name) => Buffer.from(archive[root + name]).toString("utf8");
const manifest = JSON.parse(read("MANIFEST.json"));
assert.equal(manifest.version, "1.0.0");
const ids = readFileSync("data/aliases.txt", "utf8")
  .trim()
  .split(/\r?\n/)
  .map((s) => s.split(" "));
const books = {},
  aliases = new Set(),
  omitted = [];
let chapters = 0,
  verses = 0,
  rows = 0,
  merged = 0;
assert.equal(manifest.books.length, ids.length);

for (const [index, [id, ...short]] of ids.entries()) {
  const meta = manifest.books[index];
  const code = id === "MRK" ? "MAR" : id;
  assert.equal(meta.book_code, code);
  const name = meta.book;
  for (const alias of [name, ...short]) {
    assert.ok(!aliases.has(alias), alias);
    aliases.add(alias);
  }
  const contents = read("data/books/" + code + ".jsonl");
  assert.equal(sha(contents), meta.sha256, code);
  const records = contents
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(records.length, meta.verses);
  const lengths = [],
    list = [];
  let inNote = false;
  for (const record of records) {
    const { chapter: ch, verse: v } = record;
    assert.equal(record.book_code, code);
    assert.equal(record.book, name);
    if (ch === lengths.length + 1) lengths.push(0);
    assert.equal(ch, lengths.length);
    assert.equal(v, ++lengths[ch - 1]);
    verses++;
    let text = record.text;
    // Cross-verse manuscript notes enclose a whole verse, e.g. John 5:3–4.
    if (inNote) {
      assert.ok(text.endsWith("）"));
      omitted.push(id + " " + ch + ":" + v);
      inNote = false;
      continue;
    }
    if (/（有古卷在此有[^）]*$/.test(text)) {
      text = text.split("（有古卷在此有")[0];
      inNote = true;
    }
    if (text === "并于上节。") {
      // In this dataset John 7:53 is physically attached to 8:1, not 7:52.
      if (id === "JHN" && ch === 7 && v === 53) continue;
      const last = list.at(-1);
      assert.equal(last[0], ch);
      assert.equal(last[2], v - 1);
      last[2] = v;
      continue;
    }
    // Remove explicit annotations and Psalm headings, keeping narrative parentheses.
    text = text.replace(
      /【[^】]*】|\[[^\]]*\]|（(?:或作|原文|有古卷)[^（）]*）/gu,
      "",
    );
    if (id === "PSA" && v === 1)
      text = text.replace(/^（(?:[^（）]|（[^（）]*）)*）/u, "");
    assert.ok(text.trim());
    if (id === "JHN" && ch === 8 && v === 1) {
      assert.equal(text, "于是各人都回家去了；耶稣却往橄榄山去，");
      list.push([7, 53, 1, text, 8]);
    } else list.push([ch, v, v, text]);
  }
  assert.equal(inNote, false);
  assert.equal(lengths.length, meta.chapters);
  chapters += lengths.length;
  rows += list.length;
  merged += list.filter(([ch, a, z, t, end]) => a !== z || end).length;
  books[id] = { name, short, lengths, rows: JSON.stringify(list) };
}
assert.deepEqual(
  [ids.length, chapters, verses, rows, merged, omitted.length],
  [66, 1189, 31103, 31021, 70, 11],
);
const packed = JSON.stringify({ books, omitted });
const indexDigest = sha(packed);
assert.equal(
  indexDigest,
  "1e5e6cf7899d54902d267b1dcb125747d9ddca75d3de5f7d5e098d69869399a6",
  "Unexpected CUV index",
);
// Verify the canonical index above before partitioning it for lazy decoding.
// A merged row belongs to its starting chapter and has one book-wide offset.
for (const book of Object.values(books)) {
  const chunks = book.lengths.map(() => []);
  const original = JSON.parse(book.rows);
  for (const row of original) chunks[row[0] - 1].push(row);
  assert.deepEqual(chunks.flat(), original);
  let offset = 0;
  book.chunks = chunks.map((rows, i) => {
    assert.ok(rows.length);
    const carry = i > 0 && chunks[i - 1].at(-1)[4] === i + 1;
    const first = offset;
    offset += rows.length;
    return { first, carry, count: rows.length, rows: JSON.stringify(rows) };
  });
  delete book.rows;
}
writeFileSync("data/bible.json", JSON.stringify({ books, omitted }));
const info = {
  edition: "简体和合本 · 神版（通行电子版）",
  source: "https://github.com/Ezra-Zhao/bible-cuv-dataset/tree/v1.0.0",
  sourceDate: "2026-10-30",
  attribution:
    "Ezra-Zhao · bible-cuv-dataset v1.0.0（1919 年和合本译文 · 圣经公会电子本字形）",
  license: "CC BY 4.0 (dataset)",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  upstream: manifest.source_lock,
  changes:
    "使用简体 text 字段，省略方括号译注、明显的或作、原文、古卷夹注及诗篇题注。按底本合写节次，约 7:53 与 8:1 合写。MAR 对应 MRK。",
  files: {
    [file]: {
      url: "https://codeload.github.com/Ezra-Zhao/bible-cuv-dataset/zip/refs/tags/v1.0.0",
      sha256: digest,
    },
  },
  books: ids.length,
  chapters,
  rows,
  merged,
  verses: verses - omitted.length,
  omitted,
  sha256: indexDigest,
  datasetLicense: read("DATASET-LICENSE.md"),
  deviations: read("DEVIATIONS.md"),
};
writeFileSync("data/source.json", JSON.stringify(info, null, 2) + "\n");
console.log(
  "Verified",
  ids.length,
  "books,",
  chapters,
  "chapters,",
  verses,
  "source records",
);
