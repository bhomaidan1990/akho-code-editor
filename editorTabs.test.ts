import assert from "node:assert/strict";
import test from "node:test";
import { extensionOf } from "./editorTabs.ts";

test("extensionOf returns lowercase suffix", () => {
  assert.equal(extensionOf("src/App.TSX"), "tsx");
  assert.equal(extensionOf("archive.tar.gz"), "gz");
  assert.equal(extensionOf("README"), "readme");
});
