import assert from "node:assert/strict";
import test from "node:test";
import { filterPaletteCommands } from "./palette.ts";

test("filterPaletteCommands matches label and hint case-insensitively", () => {
  const commands = [
    { label: "Open File", hint: "Ctrl O" },
    { label: "Toggle Git", hint: "Source control" },
  ];
  assert.deepEqual(filterPaletteCommands(commands, "git"), [commands[1]]);
  assert.deepEqual(filterPaletteCommands(commands, "ctrl"), [commands[0]]);
  assert.deepEqual(filterPaletteCommands(commands, ""), commands);
});
