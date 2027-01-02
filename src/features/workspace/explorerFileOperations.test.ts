import assert from "node:assert/strict";
import { test } from "node:test";

import {
  explorerAncestorDirectories,
  explorerChildPath,
  explorerDirectoryForEntry,
  explorerParentDirectory,
  isSingleFileName,
  workspaceRelativePath,
} from "./explorerFileOperations.ts";

test("maps selected files to their containing directory", () => {
  assert.equal(explorerDirectoryForEntry("main.ts", false), ".");
  assert.equal(explorerDirectoryForEntry("src/lib/main.ts", false), "src/lib");
});

test("keeps a selected directory as the create target", () => {
  assert.equal(explorerDirectoryForEntry("src/lib", true), "src/lib");
  assert.equal(explorerDirectoryForEntry(".", true), ".");
});

test("builds child paths without adding a dot segment at the workspace root", () => {
  assert.equal(explorerChildPath(".", "main.ts"), "main.ts");
  assert.equal(explorerChildPath("src/lib", "main.ts"), "src/lib/main.ts");
});

test("returns each parent needed to restore an expanded nested directory", () => {
  assert.deepEqual(explorerAncestorDirectories("."), []);
  assert.deepEqual(explorerAncestorDirectories("src/lib/utils"), [
    "src",
    "src/lib",
    "src/lib/utils",
  ]);
});

test("accepts a single file name and rejects path traversal or separators", () => {
  assert.equal(isSingleFileName("main.ts"), true);
  assert.equal(isSingleFileName(".."), false);
  assert.equal(isSingleFileName("../outside.ts"), false);
  assert.equal(isSingleFileName("src/main.ts"), false);
  assert.equal(isSingleFileName("src\\main.ts"), false);
  assert.equal(isSingleFileName(""), false);
});

test("workspace relative path fails closed on empty and nested roots", () => {
  assert.equal(workspaceRelativePath("/project/src/main.ts", "/project"), "src/main.ts");
  assert.equal(workspaceRelativePath("/project-extra/src/main.ts", "/project"), "/project-extra/src/main.ts");
  assert.equal(workspaceRelativePath("/project/src/main.ts", ""), "/project/src/main.ts");
  assert.equal(workspaceRelativePath("/project/src/main.ts", "/project/"), "src/main.ts");
  assert.equal(workspaceRelativePath("/src/main.ts", "/"), "src/main.ts");
  assert.equal(workspaceRelativePath("/project", "/project"), ".");
});
