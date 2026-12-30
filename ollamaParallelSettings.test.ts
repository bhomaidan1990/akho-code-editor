import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  OllamaParallelLoadGate,
  OllamaParallelSaveGate,
  ollamaParallelErrorStatus,
  ollamaParallelResultMatches,
  sameOllamaParallelSettings,
  ollamaParallelLoadStatus,
  ollamaParallelSaveRequest,
  ollamaParallelSaveStatus,
  parseOllamaParallelResult,
  validateOllamaParallelSettings,
} from "./ollamaParallelSettings.ts";

const settings = { scope: "local", parallelSlots: 2, maxLoadedModels: 1, contextWarningTokens: 32768 };

test("save request always disables restart and validates bounds", () => {
  assert.deepEqual(ollamaParallelSaveRequest(settings), { ...settings, restart: false });
  assert.throws(() => validateOllamaParallelSettings({ ...settings, parallelSlots: 0 }), /parallelSlots/);
  assert.throws(() => validateOllamaParallelSettings({ ...settings, scope: " " }), /scope/);
});

test("save status never claims applied or restarted", () => {
  const result = parseOllamaParallelResult({
    scope: "local", settings, applied: true, restarted: true,
    health: { ok: true, models: ["a"], loaded: [] },
  });
  assert.equal(ollamaParallelSaveStatus(result), "Saved. Ollama was not restarted. Restart Ollama manually to apply server slots.");
});

test("offline and load status are truthful", () => {
  const result = parseOllamaParallelResult({ scope: "gpu", settings: { ...settings, scope: "ignored" }, health: { ok: false } });
  assert.match(ollamaParallelLoadStatus(result), /gpu: offline, 0 models, 0 loaded/);
  assert.match(ollamaParallelSaveStatus(result), /offline and was not restarted/);
});

test("invalid backend responses fail closed", () => {
  assert.throws(() => parseOllamaParallelResult(null), /result/);
  assert.throws(() => parseOllamaParallelResult({ scope: "local", settings: { ...settings, maxLoadedModels: 99 } }), /maxLoadedModels/);
  assert.throws(() => parseOllamaParallelResult({ scope: "local", settings, health: { ok: "yes" } }), /health/);
  assert.throws(() => parseOllamaParallelResult({ scope: "local", settings, warning: 3 }), /warning/);
});

test("stale or dirty loads cannot overwrite current edits", () => {
  const gate = new OllamaParallelLoadGate();
  const first = gate.begin("local");
  const second = gate.begin("gpu");
  assert.equal(gate.current(first, "local", "gpu", false), false);
  assert.equal(gate.current(second, "gpu", "local", false), false);
  assert.equal(gate.current(second, "gpu", "gpu", true), false);
  assert.equal(gate.current(second, "gpu", "gpu", false), true);
});

test("save gate rejects concurrent saves and stale completion", () => {
  const gate = new OllamaParallelSaveGate();
  const first = gate.begin(settings);
  assert.notEqual(first, null);
  assert.equal(gate.begin({ ...settings, parallelSlots: 3 }), null);
  assert.equal(gate.finish(first!, settings), true);
  const second = gate.begin(settings);
  assert.notEqual(second, null);
  assert.equal(gate.finish(first!, settings), false);
  assert.equal(gate.finish(second!, { ...settings, parallelSlots: 3 }), false);
});

test("error status preserves backend detail without restart claim", () => {
  assert.equal(
    ollamaParallelErrorStatus("save", "gpu", new Error("Error: backend 503 offline")),
    "Could not save Ollama parallel settings for gpu: backend 503 offline. Ollama was not restarted.",
  );
  assert.match(ollamaParallelErrorStatus("load", "local", "network down"), /Could not load.*local: network down/);
});

test("result scope and snapshot equality guard dirty clearing", () => {
  const result = parseOllamaParallelResult({ scope: "gpu", settings, health: { ok: false } });
  assert.equal(ollamaParallelResultMatches(result, "local"), false);
  assert.equal(ollamaParallelResultMatches(result, "gpu"), true);
  assert.equal(sameOllamaParallelSettings(settings, { ...settings }), true);
  assert.equal(sameOllamaParallelSettings(settings, { ...settings, scope: "gpu" }), false);
});

test("initialization is explicit and load retries on settings open", () => {
  const workbench = readFileSync(new URL("./workbench.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  assert.match(workbench, /function wireSettings\(\) \{\s*wireOllamaParallel\(\);/);
  const reset = workbench.slice(workbench.indexOf("function resetProviderForm()"), workbench.indexOf("function startEditProvider"));
  assert.doesNotMatch(reset, /wireOllamaParallel/);
  assert.match(workbench, /wireOllamaParallel\(\);\s*if \(!ollamaParallelDirty && !ollamaParallelSaveGate\.saving\)/);
  const open = workbench.slice(workbench.indexOf("async function openSettings"), workbench.indexOf("function renderSavedLine"));
  assert.ok(open.indexOf("loadOllamaParallel") < open.indexOf("renderProviders"));
  assert.ok(open.indexOf("renderOllamaRow") < open.indexOf("renderProviders"));
  assert.match(index, /id="ollama-parallel-save"/);
  assert.match(index, /id="ollama-parallel-status"[^>]*aria-live="polite"/);
});
