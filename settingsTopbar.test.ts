import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const workbench = readFileSync(
  new URL("./workbench.ts", import.meta.url),
  "utf8",
);
const index = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const hostApi = readFileSync(new URL("./hostApi.ts", import.meta.url), "utf8");
const css = readFileSync(new URL("./workbench.css", import.meta.url), "utf8");

test("Settings leaves the topbar controllable", () => {
  // Settings renders below the topbar, so inerting the whole app also
  // disabled the visible theme toggle, search, menus and project tabs.
  assert.doesNotMatch(workbench, /app\.inert\s*=/);
  assert.match(workbench, /child\.id !== "topbar"/);
  assert.match(workbench, /child\.inert = overlay === settings/);
  assert.match(index, /id="settings"[^>]*>/);
  assert.match(index, /aria-modal="false"/);
});

test("sidebar has file tree and no chat models section", () => {
  assert.match(index, /id="tree"/);
  assert.doesNotMatch(index, /Chat models/);
  assert.doesNotMatch(index, /id="model-rows"/);
  assert.doesNotMatch(workbench, /renderChatModels/);
});

test("terminal and logs live in the bottom panel, not the left rail", () => {
  const rail = index.match(/<nav id="workspace-nav"[\s\S]*?<\/nav>/)![0];
  assert.doesNotMatch(rail, /Terminal|Logs/);
  const panel = index.match(
    /<section id="bottom-panel"[\s\S]*?<\/section>/,
  )![0];
  assert.match(panel, /data-panel="terminal"/);
  assert.match(panel, /data-panel="logs"/);
});

test("mode selector lives in chatbox, not topbar", () => {
  assert.doesNotMatch(index, /mode-segmented/);
  assert.doesNotMatch(workbench, /syncModeSegmented/);
});

test("disconnected SSH publishes zero models", () => {
  assert.match(workbench, /Disconnected · 0 models/);
  assert.match(workbench, /const stale = info\.providers\.filter/);
  assert.match(workbench, /host\.connected/);
});

test("saved SSH devices are exposed disconnected to model picker", () => {
  assert.match(hostApi, /desktopSshMachines/);
  assert.match(hostApi, /entry\.source === "saved"/);
  assert.match(hostApi, /Disconnected · 0 models/);
  assert.match(workbench, /b\.source === "saved"/);
});

test("command palette search is centered in top title bar", () => {
  assert.match(css, /#topbar \.spacer \{\s*display: none;/);
  assert.match(css, /\.search \{[\s\S]*?left: 50%;[\s\S]*?transform: translateX\(-50%\);/);
  assert.match(index, /class="search" data-command="palette"/);
});

test("workspace tab is not in top bar, workspace is in explorer", () => {
  assert.doesNotMatch(index, /id="project-tabs"/);
  assert.match(index, /id="workspace-name"/);
  assert.doesNotMatch(css, /\.project-tab/);
});

test("open folder double-click browses into host folders", () => {
  assert.match(workbench, /item\.ondblclick = \(\) => \{\s*if \(entry\.isDir\) void showOpenFolder\(entry\.path\);/);
  assert.doesNotMatch(workbench, /ondblclick[\s\S]{0,120}openFolderEntry/);
  assert.match(workbench, /double-click browses into a folder/);
});

test("every shell form field has unique id, name and autocomplete", () => {
  const fields = [...index.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)].map((m) => m[0]);
  assert.ok(fields.length > 20);
  const ids = new Set<string>();
  for (const field of fields) {
    const id = field.match(/\bid="([^"]+)"/)?.[1];
    assert.ok(id, field);
    assert.ok(!ids.has(id), id);
    ids.add(id);
    assert.match(field, /\bname="[^"]+"/, field);
    assert.match(field, /\bautocomplete="[^"]+"/, field);
  }
});

test("Close Folder is disabled without an open workspace on every surface", () => {
  assert.match(index, /id="file-menu-close"[^>]*disabled/);
  assert.match(workbench, /file-menu-close[\s\S]{0,160}\.disabled = !state\.activeId/);
  assert.match(workbench, /label: "Close Folder",[\s\S]{0,220}disabled: !active/);
  assert.match(workbench, /aria-disabled", String\(command\.disabled === true\)/);
  assert.match(workbench, /if \(command\.disabled\) return;/);
  assert.match(workbench, /\{ id: "close-folder", label: "Close Folder", disabled: !activeProjectId \}/);
  assert.match(css, /#palette-list li\.disabled/);
  assert.match(css, /\.file-menu button:hover:not\(:disabled\)/);
});
