import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  mkdirSync,
  existsSync,
  utimesSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const zip = manifest.id + "-v" + manifest.version + ".zip";
const files = ["main.js", "styles.css", "manifest.json", "source.json"].map(
  (f) => "bible-peek/" + f,
);
// Pin the file dates to the edition date and never inherit stale entries from a prior zip.
const date = new Date(
  JSON.parse(readFileSync("data/source.json", "utf8")).sourceDate +
    "T00:00:00Z",
);
for (const f of files) utimesSync("dist/" + f, date, date);
const bytes = execFileSync("zip", ["-q", "-X", "-", ...files], {
  cwd: "dist",
  env: { ...process.env, TZ: "UTC" },
  maxBuffer: 8 * 1024 * 1024,
});
writeFileSync(zip, bytes);
const digest = createHash("sha256").update(bytes).digest("hex");
writeFileSync(zip + ".sha256", digest + "  " + zip + "\n");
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
