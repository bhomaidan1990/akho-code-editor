import assert from "node:assert/strict";
import test from "node:test";
import { visibleLogText } from "./diagnostics.ts";

test("visibleLogText hides cleared prefix only", () => {
  assert.equal(visibleLogText("abc", null), "abc");
  assert.equal(visibleLogText("abcdef", "abc"), "def");
  assert.equal(visibleLogText("xyz", "abc"), "xyz");
});
