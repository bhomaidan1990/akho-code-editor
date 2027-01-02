import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const workbench = readFileSync(
  new URL("../../workbench.ts", import.meta.url),
  "utf8",
);
const index = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
const hostApi = [
  ...readdirSync(new URL("../../integration", import.meta.url))
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => "../../integration/" + name),
]
  .map((name) => readFileSync(new URL("./" + name, import.meta.url), "utf8"))
  .join("\n");
const settings = readFileSync(
  new URL("./settingsPanel.ts", import.meta.url),
  "utf8",
);
const explorer = readFileSync(
  new URL("../workspace/explorer.ts", import.meta.url),
  "utf8",
);
const palette = readFileSync(
  new URL("../navigation/palette.ts", import.meta.url),
  "utf8",
);
const gitWiring = readFileSync(
  new URL("../git/gitWiring.ts", import.meta.url),
  "utf8",
);
const workspace = readFileSync(
  new URL("../workspace/workspace.ts", import.meta.url),
  "utf8",
);
const css = readdirSync(new URL("../../../styles", import.meta.url))
  .filter((name) => name.endsWith(".css"))
  .sort()
  .map((name) =>
    readFileSync(new URL("../../../styles/" + name, import.meta.url), "utf8"),
  )
  .join("");

test("Settings leaves the topbar controllable", () => {
  // Settings renders below the topbar, so inerting the whole app also
  // disabled the visible theme toggle, search, menus and project tabs.
  assert.doesNotMatch(workbench, /app\.inert\s*=/);
  assert.match(settings, /child\.id !== "topbar"/);
  assert.match(settings, /child\.inert = overlay === settings/);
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
  assert.match(settings, /SSH disconnected · 0 models/);
  assert.match(settings, /const stale = info\.providers\.filter/);
  assert.match(settings, /host\.connected/);
});

test("SSH devices are exposed disconnected to model picker with connect contract", () => {
  assert.match(hostApi, /desktopSshMachines/);
  assert.doesNotMatch(hostApi, /\.filter\(\(entry: any\) => entry\.source === "saved"\)/);
  assert.match(hostApi, /Disconnected · 0 models/);
  assert.match(hostApi, /modelIds/);
  assert.doesNotMatch(hostApi, /return this\.list\(\)/);
  assert.match(settings, /b\.source === "saved"/);
  assert.match(settings, /duplicateLocalProviderIds/);
  assert.match(settings, /localInference\?\.models/);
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
  assert.match(workspace, /item\.ondblclick = \(\) => \{\s*if \(entry\.isDir\) void showOpenFolder\(entry\.path\);/);
  assert.doesNotMatch(workspace, /ondblclick[\s\S]{0,120}openFolderEntry/);
  assert.match(workspace, /double-click or Go browses/);
});

test("open folder honors typed and selected host paths", () => {
  assert.match(workspace, /function folderBrowserOpenTarget/);
  assert.match(
    workspace,
    /return typed \|\| folderBrowserSelected \|\| folderBrowserPath;/,
  );
  assert.match(
    workspace,
    /folder-browser-input"\)\.value =\s*folderBrowserSelected \|\| folderBrowserPath;/,
  );
  assert.match(workspace, /Open selected folder/);
  assert.match(
    workspace,
    /folder-browser-open"\)\.onclick = \(\) =>\s*void openFolderEntry\(folderBrowserOpenTarget\(\)\);/,
  );
  assert.match(
    workspace,
    /event\.key === "Enter" && entry\.isDir[\s\S]{0,120}openFolderEntry\(entry\.path\)/,
  );
});

test("single folder replacement resets explorer git terminal and chat", () => {
  assert.doesNotMatch(workbench, /Switch to \$\{p\.name\}/);
  assert.match(workspace, /async function confirmReplaceFolder/);
  assert.match(workspace, /Save all and open/);
  assert.match(workspace, /Discard unsaved and open/);
  assert.match(workbench, /resetTerminals\(\);/);
  assert.match(gitWiring, /gitState = undefined;/);
  assert.match(workbench, /void gitWiring\.refreshGit\(\);/);
  assert.match(workspace, /open\.onclick = \(\) => void openFolderEntry\(entry\.path\);/);
  assert.match(hostApi, /projects: active \? \[active\] : \[\]/);
  assert.match(hostApi, /reloadChatFrame\(id\)/);
  assert.match(hostApi, /method: "DELETE"/);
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
  assert.match(workspace, /file-menu-close[\s\S]{0,160}\.disabled = !state\.activeId/);
  assert.match(explorer, /label: "Close Folder",[\s\S]{0,220}disabled: !deps\.getActiveProjectId\(\)/);
  assert.match(palette, /aria-disabled", String\(command\.disabled === true\)/);
  assert.match(palette, /if \(command\.disabled\) return;/);
  assert.match(explorer, /\{ id: "close-folder", label: "Close Folder", disabled: !deps\.getActiveProjectId\(\) \}/);
  assert.match(css, /#palette-list li\.disabled/);
  assert.match(css, /\.file-menu button:hover:not\(:disabled\)/);
});

test("Ollama parallel save does not claim to restart Ollama", () => {
  assert.ok(!index.includes("Apply and Restart"));
  assert.ok(index.includes("Save, Manual Restart Required"));
  assert.ok(!index.includes(">Apply</button>"));
  assert.ok(index.includes("Saving does not restart Ollama"));
  assert.ok(!workbench.includes("saveOllamaParallel(true)"));
  assert.ok(!workbench.includes("Restarted and rediscovered"));
});

test("Source Control rail is a narrow elegant icon only", () => {
  const rail = index.match(/<nav id="workspace-nav"[\s\S]*?<\/nav>/)![0];
  const button = rail.match(/<button[\s\S]*?data-command="toggle-git"[\s\S]*?<\/button>/)![0];
  assert.match(button, /aria-label="Source Control"/);
  assert.match(button, /title="Source Control"/);
  assert.doesNotMatch(button, />\s*Git\s*</);
  assert.match(button, /viewBox="0 0 22 30"/);
  assert.match(css, /\.git-rail-button svg \{ width: 22px; height: 30px; stroke-width: 1\.5; \}/);
  assert.match(css, /\.git-badge \{[\s\S]*?right: -14px;[\s\S]*?bottom: -6px;/);
  assert.match(readFileSync(new URL("../git/gitWiring.ts", import.meta.url), "utf8"), /Source Control, \$\{count\} changes/);
});

test("overlay Escape dismisses layered find and edit before closing", () => {
  assert.match(workbench, /window\.addEventListener\(\s*"keydown",\s*\(event\) => \{\s*if \(event\.key !== "Escape"\) return;/);
  assert.match(workbench, /provider-add[\s\S]{0,300}resetProviderForm\(\)/);
  assert.match(workbench, /settings-search[\s\S]{0,300}applySettingsSearch\(""\)/);
  assert.match(workbench, /closeOverlays\(\);[\s\S]{0,80}\},\s*true,\s*\);/);
  assert.match(workbench, /document\.addEventListener\("click"[\s\S]{0,300}file-menu/);
});

test("Settings local row dedupes Local, formats endpoint, probes status", () => {
  assert.match(settings, /dedupeLocalTitle\(/);
  assert.match(settings, /formatEndpointDisplay\(provider\.apiBase\)/);
  assert.doesNotMatch(settings, /\$\{provider\.apiBase \?\? host\}/);
  assert.match(settings, /provider\.provider === "llamarack"[\s\S]{0,400}deps\.desktop\.testProvider\(provider\.id\)/);
});
