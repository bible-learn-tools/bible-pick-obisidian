import { build } from "esbuild";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const { outputFiles } = await build({
  entryPoints: ["tests/preview.ts"],
  alias: { obsidian: resolve("tests/obsidian.ts") },
  bundle: true,
  write: false,
});
const page = readFileSync("tests/preview.html");
const css = readFileSync("styles.css");
createServer((req, res) => {
  const route = new Map([
    ["/", ["text/html", page]],
    ["/styles.css", ["text/css", css]],
    ["/preview.js", ["text/javascript", outputFiles[0].contents]],
  ]).get(req.url.split("?")[0]);
  if (!route) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": route[0] + "; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(route[1]);
}).listen(48129, "127.0.0.1", () =>
  console.log("Local test http://127.0.0.1:48129/"),
);
