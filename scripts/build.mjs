import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("dist/bible-peek", { recursive: true });
await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  outfile: "dist/bible-peek/main.js",
  format: "cjs",
  platform: "browser",
  charset: "utf8",
  target: "es2022",
  external: ["obsidian", "@codemirror/*", "@lezer/*"],
});
// Existing Windows checkouts may still have CRLF before the next checkout.
for (const f of ["manifest.json", "styles.css", "data/source.json"])
  writeFileSync(
    "dist/bible-peek/" + f.split("/").pop(),
    readFileSync(f, "utf8").replaceAll("\r\n", "\n"),
  );
