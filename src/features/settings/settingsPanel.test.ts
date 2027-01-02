import assert from "node:assert/strict";
import test from "node:test";
import { cleanEntryTitle, deviceDisplayName } from "./settingsPanel.ts";

test("cleanEntryTitle strips SSH and device suffixes", () => {
  assert.equal(cleanEntryTitle("LlamaRack (SSH: ai-pc)"), "LlamaRack");
  assert.equal(cleanEntryTitle("Models (ai-pc)", "ai-pc"), "Models");
  assert.equal(cleanEntryTitle("  Plain  "), "Plain");
});

test("deviceDisplayName falls back to SSH", () => {
  assert.equal(deviceDisplayName(undefined), "SSH");
  assert.equal(deviceDisplayName(""), "SSH");
});
