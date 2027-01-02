import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const index = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
const workbench = readFileSync(new URL("./settingsPanel.ts", import.meta.url), "utf8");

test("default Settings hides Ollama options, LlamaRack is first and SSH defaults to 8888", () => {
  assert.match(index, /<option value="llamarack">LlamaRack \/ llama\.cpp<\/option>/);
  assert.match(index, /<option value="ollama" hidden>Ollama \(legacy, deprecated\)<\/option>/);
  assert.match(index, /<option value="start" hidden>/);
  assert.match(index, /id="ollama-edit" hidden/);
  assert.match(index, /id="ssh-remote"[^>]*value="8888"/s);
  assert.doesNotMatch(index, /data-command="ollama-ssh"/);
  assert.match(index, /data-command="ssh-models"/);
});

test("explicit legacy toggle reveals Ollama, existing explicit config stays editable", () => {
  assert.match(index, /id="legacy-ollama-enabled"/);
  assert.match(index, /Show Ollama models/);
  assert.doesNotMatch(index, /id="legacy-ollama-enabled"[^>]*checked/);
  assert.match(workbench, /akho\.legacyOllamaEnabled/);
  assert.match(workbench, /provider\.provider === "ollama"/);
  assert.match(workbench, /Boolean\(info\.ollamaUrl\)/);
});
