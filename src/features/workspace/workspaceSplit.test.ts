import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const css = readdirSync(new URL("../../../styles", import.meta.url))
  .filter((name) => name.endsWith(".css"))
  .sort()
  .map((name) =>
    readFileSync(new URL("../../../styles/" + name, import.meta.url), "utf8"),
  )
  .join("");
const rule = (selector: string) =>
  css.split(`${selector} {`)[1]?.split("}")[0] ?? "";

test("single editor group fills the center instead of shrinking to content", () => {
  assert.match(rule("#editor-groups > *"), /flex:\s*1 1 auto;/);
  assert.match(rule("#editor-groups > *"), /min-width:\s*0;/);
  assert.match(rule(".split-pane"), /width:\s*100%;/);
  assert.match(rule(".split-pane"), /height:\s*100%;/);
});

test("chat panel drag width persists and double click toggles full width", () => {
  const split = readFileSync(new URL("./workspaceSplit.tsx", import.meta.url), "utf8");
  assert.match(split, /akho-chat-width/);
  assert.match(split, /addEventListener\("dblclick"/);
  assert.match(split, /minSize=\{240\}/);
  assert.match(split, /minSize=\{200\}/);
  assert.match(split, /minSize=\{0\}/);
});

test("opening a plan can restore a collapsed center editor", () => {
  const split = readFileSync(new URL("./workspaceSplit.tsx", import.meta.url), "utf8");
  assert.match(split, /ensureEditorVisible\(\): boolean/);
  assert.match(split, /paneWidth\(panes\.editor\) >= 320/);
  assert.match(split, /handle\.current\?\.resize/);
});
