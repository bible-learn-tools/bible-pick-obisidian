import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
await build({
  entryPoints: ["tests/suite.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["jsdom"],
  alias: { obsidian: resolve("tests/obsidian.ts") },
  outfile: "tests/.run.cjs",
});
process.exitCode =
  spawnSync(process.execPath, ["--test", "tests/.run.cjs"], {
    stdio: "inherit",
  }).status ?? 1;
