import assert from "node:assert/strict";
import test from "node:test";
import { visibleLogText } from "./diagnostics.ts";

test("visibleLogText hides cleared prefix only", () => {
  assert.equal(visibleLogText("abc", null), "abc");
  assert.equal(visibleLogText("abcdef", "abc"), "def");
  assert.equal(visibleLogText("xyz", "abc"), "xyz");
});

test("Problems empty state does not claim language server coverage", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./diagnostics.ts", import.meta.url), "utf8");
  assert.match(source, /built-in Monaco diagnostics/);
  assert.match(source, /No language server is connected/);
  assert.match(
    source,
    /Built-in diagnostics only, no language server is connected/,
  );
});
