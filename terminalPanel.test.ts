import assert from "node:assert/strict";
import test from "node:test";
import { stripAnsi } from "./terminalPanel.ts";

test("stripAnsi removes escapes and normalizes line endings", () => {
  assert.equal(stripAnsi("\x1b[31mred\x1b[0m\r\nnext\r"), "red\nnext\n");
  assert.equal(stripAnsi("\x1b]0;title\x07plain"), "plain");
});
