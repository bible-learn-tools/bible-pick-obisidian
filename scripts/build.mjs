import { build } from "esbuild";
import { mkdirSync, copyFileSync } from "node:fs";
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
for (const f of ["manifest.json", "styles.css", "data/source.json"])
  copyFileSync(f, "dist/bible-peek/" + f.split("/").pop());
