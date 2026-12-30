import assert from "node:assert/strict";
import test from "node:test";
import {
  OllamaParallelLoadGate,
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
