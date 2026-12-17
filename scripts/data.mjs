import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const sha = (raw) => createHash("sha256").update(raw).digest("hex");
const files = {};
function unpack(format, pattern, digest) {
  const f = "cmn-cu89s_" + format + ".zip";
  const path = "data/" + f;
  assert.equal(sha(readFileSync(path)), digest, f + " checksum mismatch");
  files[f] = { url: "https://ebible.org/Scriptures/" + f, sha256: digest };
  return execFileSync("unzip", ["-p", path, pattern], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}
const xml = unpack(
  "vpl",
  "*_vpl.xml",
  "cc7b6514be85e485014a42b3b1756555c99066a86044a57ae66e6494b22f0d67",
);
const usfm = unpack(
  "usfm",
  "*.usfm",
  "569bca1d5e5b33142b63d2856ba4a9f53c8087c66c1f53f9e4ed8f44630555f9",
);
const books = {},
  keys = new Set(),
  aliases = new Set();
const ids = readFileSync("data/aliases.txt", "utf8")
  .trim()
  .split(/\r?\n/)
  .map((s) => s.split(" "));
for (const [id, ...short] of ids) {
  const part = usfm.split("\\id " + id + " ")[1].split("\\id ")[0];
  const name = part.match(/\\toc1 (.+)/)[1].trim();
  for (const alias of [name, ...short]) {
    assert.ok(!aliases.has(alias), alias);
    aliases.add(alias);
  }
  books[id] = { name, short, lengths: [], rows: [] };
  let ch;
  for (const [, tag, num] of part.matchAll(/\\(c|v) (\d+(?:-\d+)?)/g)) {
    if (tag === "c") ch = num;
    else keys.add([id, ch, num].join(" "));
  }
}
let chapters = 0,
  rows = 0,
  merged = 0,
  verses = 0;
const omitted = [];
// This pinned VPL XML has no nested tags, entities or alternate attribute layouts.
for (const [, id, chapter, v, end, raw] of xml.matchAll(
  /<v b="(\w+)" c="(\d+)" v="(\d+)(?:-(\d+))?">([^<&]+)<\/v>/g,
)) {
  const key = [id, chapter, end ? v + "-" + end : v].join(" ");
  assert.ok(keys.delete(key), key);
  const book = books[id],
    first = +v,
    last = +(end || v),
    ch = +chapter;
  if (!book.lengths[ch - 1]) {
    assert.equal(ch, book.lengths.length + 1);
    book.lengths.push(0);
    chapters++;
  }
  const prev = book.lengths[ch - 1];
  assert.ok(first > prev && last >= first);
  for (let i = prev + 1; i < first; i++) omitted.push(id + " " + ch + ":" + i);
  book.lengths[ch - 1] = last;
  const text = raw.replace(/ +$/, "");
  assert.ok(text.trim());
  book.rows.push([ch, first, last, text]);
  rows++;
  if (end) merged++;
  verses += last - first + 1;
}
assert.equal(keys.size, 0);
assert.deepEqual(
  [ids.length, chapters, rows, merged, verses, omitted.length],
  [66, 1189, 31021, 70, 31092, 11],
);
for (const book of Object.values(books)) book.rows = JSON.stringify(book.rows);
const packed = JSON.stringify({ books, omitted });
writeFileSync("data/bible.json", packed);
const info = {
  edition: "简体新标点和合本 · 神版",
  source: "https://ebible.org/bible/details.php?id=cmn-cu89s",
  license: "Public Domain",
  sourceDate: "2026-11-10",
  files,
  books: ids.length,
  chapters,
  rows,
  merged,
  verses,
  omitted,
  sha256: sha(packed),
};
writeFileSync("data/source.json", JSON.stringify(info, null, 2) + "\n");
console.log(
  "Verified",
  ids.length,
  "books,",
  chapters,
  "chapters,",
  rows,
  "VPL rows against USFM",
);
