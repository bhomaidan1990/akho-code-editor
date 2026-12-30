import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("editor shell assets revalidate and carry content hash", () => {
  const nginx = readFileSync("nginx.conf.template", "utf8");
  const build = readFileSync("scripts/build.mjs", "utf8");
  assert.match(nginx, /index\\\.html\|workbench/);
  assert.match(nginx, /Cache-Control "no-cache"/);
  assert.match(build, /workbench\.css\?v=\$\{hash\("workbench\.css"\)\}/);
  assert.match(build, /workbench\.js\?v=\$\{hash\("workbench\.js"\)\}/);
});
