import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  boundedDiffOptions,
  siblingAssetUrl,
  workerFileForLabel,
} from "./monacoWorkers.ts";

test("routes supported Monaco languages to their dedicated workers", () => {
  for (const label of ["json"]) {
    assert.equal(workerFileForLabel(label), "json.worker.js");
  }
  for (const label of ["css", "scss", "less"]) {
    assert.equal(workerFileForLabel(label), "css.worker.js");
  }
  for (const label of ["html", "handlebars", "razor"]) {
    assert.equal(workerFileForLabel(label), "html.worker.js");
  }
  for (const label of ["typescript", "javascript"]) {
    assert.equal(workerFileForLabel(label), "ts.worker.js");
  }
});

test("worker routing tolerates label case, space, and react or jsonc aliases", () => {
  assert.equal(workerFileForLabel(" JSONC "), "json.worker.js");
  assert.equal(workerFileForLabel("TypeScriptReact"), "ts.worker.js");
  assert.equal(workerFileForLabel("javascriptreact"), "ts.worker.js");
});

test("uses the generic editor worker for unrecognized labels", () => {
  assert.equal(workerFileForLabel("editorWorker"), "editor.worker.js");
  assert.equal(workerFileForLabel(""), "editor.worker.js");
});

test("worker URLs resolve beside the bundle, not the page route", () => {
  assert.equal(
    siblingAssetUrl(
      "json.worker.js",
      "https://host/editor/workbench.js?v=abc",
      "https://host/workspace/deep/route?token=x",
    ),
    "https://host/editor/json.worker.js",
  );
  assert.equal(
    siblingAssetUrl("ts.worker.js", undefined, "https://host/editor/"),
    "https://host/editor/ts.worker.js",
  );
});

test("every routed worker file is emitted by the build", () => {
  const build = readFileSync(
    new URL("../../../scripts/build.mjs", import.meta.url),
    "utf8",
  );
  for (const label of ["json", "css", "html", "typescript", "editorWorker"]) {
    const file = workerFileForLabel(label).replace(/\.js$/, "");
    assert.match(build, new RegExp(`"${file.replace(".", "\\.")}"`));
  }
});

test("diff computation is bounded and collapses inline when narrow", () => {
  assert.equal(boundedDiffOptions.useInlineViewWhenSpaceIsLimited, true);
  assert.equal(boundedDiffOptions.renderSideBySideInlineBreakpoint, 900);
  assert.ok(boundedDiffOptions.maxComputationTime > 0);
  assert.ok(boundedDiffOptions.maxComputationTime <= 5000);
  assert.ok(boundedDiffOptions.maxFileSize > 0);
  assert.ok(boundedDiffOptions.maxFileSize <= 50);
});
