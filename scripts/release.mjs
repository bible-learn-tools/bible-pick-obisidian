import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  mkdirSync,
  existsSync,
} from "node:fs";
import { zipSync } from "fflate";
import { createHash } from "node:crypto";
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const releaseDir = `releases/v${manifest.version}`;
const filename = `${manifest.id}-v${manifest.version}.zip`;
const zip = `${releaseDir}/${filename}`;
const files = ["main.js", "styles.css", "manifest.json", "source.json"].map(
  (f) => "bible-peek/" + f,
);
// ZIP stores local wall time. Use the same midnight in every time zone.
const { sourceDate } = JSON.parse(readFileSync("data/source.json", "utf8"));
const entries = Object.fromEntries(
  files.map((f) => [f, readFileSync("dist/" + f)]),
);
const bytes = zipSync(entries, { mtime: new Date(sourceDate + "T00:00:00") });
mkdirSync(releaseDir, { recursive: true });
writeFileSync(zip, bytes);
const digest = createHash("sha256").update(bytes).digest("hex");
writeFileSync(zip + ".sha256", digest + "  " + filename + "\n");
for (const vault of ["test-vault", "Bible-Peek-Demo"]) {
  const dir = vault + "/.obsidian/plugins/";
  mkdirSync(dir + "bible-peek", { recursive: true });
  for (const f of files) copyFileSync("dist/" + f, dir + f);
  if (!existsSync(vault + "/.obsidian/community-plugins.json"))
    writeFileSync(
      vault + "/.obsidian/community-plugins.json",
      '["bible-peek"]\n',
    );
  if (!existsSync(vault + "/示例笔记.md"))
    copyFileSync("示例笔记.md", vault + "/示例笔记.md");
}
console.log(zip, digest);
