import type { ProjectState } from "./integration/hostApi.ts";
import { createHostApi } from "./integration/hostApi.ts";
import * as monaco from "monaco-editor/editor";
import "monaco-editor/features/register.all";
import {
  css,
  html,
  json,
  typescript,
} from "monaco-editor/languages/features/register.all";
import "monaco-editor/languages/definitions/css/register";
import "monaco-editor/languages/definitions/html/register";
import "monaco-editor/languages/definitions/javascript/register";
import "monaco-editor/languages/definitions/less/register";
import "monaco-editor/languages/definitions/scss/register";
import "monaco-editor/languages/definitions/typescript/register";

import "../styles/01-base.css";
import "../styles/02-layout.css";
import "../styles/03-welcome.css";
import "../styles/04-explorer.css";
import "../styles/05-editor.css";
import "../styles/06-overlays.css";
import "../styles/07-settings.css";
import "../styles/08-palette-models.css";
import "../styles/09-settings-page.css";
import "../styles/10-preview-plan.css";
import "../styles/11-problems.css";
import "../styles/12-editor-groups.css";
import "../styles/13-git.css";
import "../styles/14-folder-browser.css";
import "../styles/15-panel.css";
import { registerInlineCompletions } from "./features/editor/autocomplete.ts";
import { byId } from "./features/shared/dom.ts";
import { createDiagnostics } from "./features/diagnostics/diagnostics.ts";
import { createCommandsFor, createPalette } from "./features/shared/palette.ts";
import { createTerminalPanel } from "./features/terminal/terminalPanel.ts";
import { createGitWiring } from "./features/git/gitWiring.ts";
import { createReviewWiring } from "./features/review/reviewWiring.ts";
import { createExplorer } from "./features/workspace/explorer.ts";
import { createWorkspace } from "./features/workspace/workspace.ts";
import { createSettingsPanel } from "./features/settings/settingsPanel.ts";
import { createPlanning } from "./features/planning/planning.ts";
import { createEditorTabs } from "./features/editor/editorTabs.ts";
import { noticeGentle } from "./features/shared/gentle.ts";
import {
  DEFAULT_EDITOR_PREFERENCES,
  readEditorPreferences,
  writeEditorPreferences,
  type EditorPreferences,
} from "./features/editor/editorPreferences.ts";
import { configureMonaco } from "./features/editor/monacoWorkers.ts";
import { getEditorGroup, listEditorGroups } from "./features/editor/editorGroups.ts";
import { renderPdf } from "./features/editor/pdfPreview.ts";
import type { ProblemDiagnostic } from "./features/diagnostics/problems.ts";
import {
  mountEditorGroupLayout,
  mountWorkspaceSplit,
  type WorkspaceSplit,
} from "./features/workspace/workspaceSplit.tsx";

const app = byId<HTMLDivElement>("app");
const chatSlot = byId("chat-slot");
const editorHost = byId<HTMLDivElement>("editor");
const diffHost = byId<HTMLDivElement>("diff-editor");
const tabsEl = byId<HTMLDivElement>("tabs");
const reviewBar = byId<HTMLDivElement>("review-bar");
const tree = byId("tree");
const panelTabs = Array.from(
  document.querySelectorAll<HTMLButtonElement>("[data-panel]"),
);
const desktop = createHostApi();
const diagnostics = createDiagnostics({
  desktop,
  closeOverlays: () => settingsPanel.closeOverlays(),
  showPanel: (panel) => showPanel(panel),
  isPanelOpen: (panel) => openPanel === panel,
  noticeGentle: (message) => noticeGentle(message),
  collectMarkerProblems: () => markerProblems(),
  openProblemFile: async (file, line, column) => {
    await editorTabs.openFile(file);
    if (line && editorTabs.getEditor()?.getModel()) {
      editorTabs.getEditor()!.setPosition({ lineNumber: line, column: column ?? 1 });
      editorTabs.getEditor()!.revealLineInCenter(line);
      editorTabs.getEditor()!.focus();
    }
  },
  onMarkersChanged: (listener) => {
    monaco.editor.onDidChangeMarkers(listener);
  },
});
const palette = createPalette({
  desktop,
  commandsFor: () => commandsFor(),
  openFile: (path) => editorTabs.openFile(path),
  openFileAt: async (path, line) => {
    await editorTabs.openFile(path);
    if (editorTabs.getEditor()?.getModel()) {
      editorTabs.getEditor()!.setPosition({ lineNumber: line, column: 1 });
      editorTabs.getEditor()!.revealLineInCenter(line);
      editorTabs.getEditor()!.focus();
    }
  },
  closeOverlays: () => settingsPanel.closeOverlays(),
  setOverlay: (overlay) => settingsPanel.setOverlay(overlay),
  getActiveProjectId: () => activeProjectId,
  resizeChat: (delta) => split.resizeChat(delta),
});
const terminalPanel = createTerminalPanel({
  desktop,
  ingestProblem: (problem) => diagnostics.ingestProblem(problem),
  isPanelOpen: (panel) => (panel ? openPanel === panel : openPanel !== null),
  isFolderSwitching: () => workspace.isFolderSwitching(),
});
const gitWiring = createGitWiring({
  desktop,
  getActiveProjectId: () => activeProjectId,
  syncChatBounds: () => syncChatBounds(),
  deleteManagedPlan: (path) => explorer.deleteManagedPlan(path),
  createDiffModel: (text, path) =>
    monaco.editor.createModel(text, editorTabs.languageFor(path)),
  showDiffModels: (models) => {
    if (!diffEditor) {
      diffEditor = monaco.editor.createDiffEditor(diffHost, {
        ...editorOptions,
        readOnly: true,
        ignoreTrimWhitespace: false,
        renderSideBySide: diffHost.clientWidth > 900,
      });
    }
    editorTabs.getGroupHost().hidden = true;
    reviewBar.hidden = true;
    diffHost.hidden = false;
    diffEditor.setModel(models);
    diffEditor.layout();
  },
  closeDiffSurface: () =>
    reviewWiring.renderReview(reviewWiring.getReview()),
});
const reviewWiring = createReviewWiring({
  desktop,
  getActiveProjectId: () => activeProjectId,
  toRelative: (path) => editorTabs.toRelative(path),
  renderTabs: () => editorTabs.renderTabs(),
  syncAllGroupViews: () => editorTabs.syncAllGroupViews(),
  saveActiveGroupViewState: () =>
    editorTabs.saveGroupViewState(editorTabs.getGroupsState().activeGroupId),
  focusEditor: () => editorTabs.getEditor()?.focus(),
  getTabs: () => editorTabs.getTabs(),
  hosts: () => ({ editorGroupHost: editorTabs.getGroupHost(), diffHost, reviewBar }),
  getDiffEditor: () => diffEditor,
  setDiffEditor: (next) => {
    diffEditor = next;
  },
  createDiffEditor: () =>
    monaco.editor.createDiffEditor(diffHost, {
      ...editorOptions,
      readOnly: true,
      ignoreTrimWhitespace: false,
      renderSideBySide: diffHost.clientWidth > 900,
    }),
  createModel: (text, path) =>
    monaco.editor.createModel(text, editorTabs.languageFor(path)),
});
const explorer = createExplorer({
  desktop,
  getTree: () => tree,
  getTabs: () => editorTabs.getTabs(),
  getGroupsState: () => editorTabs.getGroupsState(),
  closeTab: (tab, groupId) => editorTabs.closeTab(tab, groupId),
  openFile: (path) => editorTabs.openFile(path),
  refreshGit: () => gitWiring.refreshGit(),
  getActiveProjectId: () => activeProjectId,
  runShortcut: (command) => runShortcut(command),
  getPlanPanelState: () => planning.getState(),
  syncPlanPanel: (state) => planning.syncPlanPanel(state),
  refreshManagedPlans: (force) => planning.refreshManagedPlans(force),
  removeManagedPlanPath: (path) => planning.removeManagedPath(path),
  renderTabs: () => editorTabs.renderTabs(),
});
const workspace = createWorkspace({
  desktop,
  setOverlay: (overlay) => settingsPanel.setOverlay(overlay),
  closeOverlays: () => settingsPanel.closeOverlays(),
  getActiveProjectId: () => activeProjectId,
  getTabs: () => editorTabs.getTabs(),
  getProjectTabs: (projectId) => editorTabs.getProjectTabs(projectId),
  isPlanRunning: () => planning.isRunning(),
});
const settingsPanel = createSettingsPanel({
  desktop,
  getActiveProjectId: () => activeProjectId,
  syncChatBounds: () => syncChatBounds(),
  showLogs: () => diagnostics.showLogs(),
  getApp: () => app,
  resetWorkspaceSearch: () => palette.resetWorkspaceSearch(),
});
const planning = createPlanning({
  desktop,
  getActiveProjectId: () => activeProjectId,
  openManagedPlan: (path) => editorTabs.openManagedPlan(path),
  deleteManagedPlan: (path) => explorer.deleteManagedPlan(path),
  openTabForPath: (path) => explorer.openTabForPath(path),
  closeTabEverywhere: (tab) => explorer.closeTabEverywhere(tab),
});
const editorTabs = createEditorTabs({
  desktop,
  monaco,
  getEditorOptions: () => editorOptions,
  getActiveProjectId: () => activeProjectId,
  syncChatBounds: () => syncChatBounds(),
  closeOverlays: () => settingsPanel.closeOverlays(),
  ensureEditorVisible: () => split?.ensureEditorVisible(),
  chatCommand: (messageType, data) => chatCommand(messageType, data),
  getApp: () => app,
  getEditorHost: () => editorHost,
  getTabsEl: () => tabsEl,
  onGroupActivated: () => {
    if (openPanel === "problems") diagnostics.renderProblems();
  },
  focusDiffEditor: () => diffEditor?.focus(),
  getReview: () => reviewWiring.getReview(),
  hideReview: () => reviewWiring.hideReview(),
  findPending: (txId) => reviewWiring.findPending(txId),
  setPendingOpenTxId: (txId) => reviewWiring.setPendingOpenTxId(txId),
  openReviewTab: (state) => reviewWiring.openReviewTab(state),
  getReviewQueue: () => reviewWiring.getQueue(),
  getReviewScope: () => reviewWiring.getScope(),
  getReviewTabState: () => reviewWiring.getTabState(),
  closeReviewTab: (txId) => reviewWiring.closeReviewTab(txId),
  closeAllReviewTabs: () => reviewWiring.closeAllReviewTabs(),
  isActivePlanPath: (path) => explorer.isActivePlanPath(path),
  deleteManagedPlan: (path) => explorer.deleteManagedPlan(path),
  pruneReviewProject: (projectId) => reviewWiring.pruneProject(projectId),
  isPlanRunning: () => planning.isRunning(),
  runShortcut: (command) => runShortcut(command),
  mountLayout: (host) => mountEditorGroupLayout(host),
  renderPdf: (host, data, path) => renderPdf(host, data, path),
});

const commandsFor = createCommandsFor({
  desktop,
  workspace,
  settingsPanel,
  editorTabs,
  diagnostics,
  palette,
  chatCommand,
  toggleExplorer: () => toggleExplorer(),
  showPanel: (panel) => showPanel(panel),
  togglePanel: (panel) => togglePanel(panel),
  persistEditorPreferences: (update) => persistEditorPreferences(update),
  getEditorPreferences: () => editorPreferences,
});

configureMonaco(monaco, { css, html, json, typescript });

const lightScheme = window.matchMedia("(prefers-color-scheme: light)");
const monacoTheme = () =>
  lightScheme.matches ? "continue-light" : "continue-dark";
lightScheme.addEventListener("change", () =>
  monaco.editor.setTheme(monacoTheme()),
);

function editorPreferenceStorage() {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => undefined };
  }
}

let editorPreferences = readEditorPreferences(editorPreferenceStorage());

const editorOptions: monaco.editor.IStandaloneEditorConstructionOptions = {
  theme: monacoTheme(),
  automaticLayout: true,
  fontFamily:
    "'JetBrains Mono', 'Fira Code', 'Cascadia Code', ui-monospace, monospace",
  fontSize: editorPreferences.fontSize,
  minimap: { enabled: editorPreferences.minimap },
  wordWrap: editorPreferences.wordWrap,
  tabSize: editorPreferences.tabSize,
  scrollBeyondLastLine: false,
  smoothScrolling: true,
  padding: { top: 10 },
  renderLineHighlight: "line",
};

function persistEditorPreferences(update: Partial<EditorPreferences>) {
  editorPreferences = { ...editorPreferences, ...update };
  writeEditorPreferences(editorPreferenceStorage(), editorPreferences);
  const options = {
    fontSize: editorPreferences.fontSize,
    minimap: { enabled: editorPreferences.minimap },
    wordWrap: editorPreferences.wordWrap,
    tabSize: editorPreferences.tabSize,
  };
  editorTabs.updateEditorOptions(options);
  diffEditor?.updateOptions(options);
  monaco.editor.remeasureFonts();
}

void document.fonts
  .load("13px 'JetBrains Mono'")
  .then(() => monaco.editor.remeasureFonts());

let split: WorkspaceSplit;
let activeProjectId: string | null = null;
let diffEditor: monaco.editor.IStandaloneDiffEditor | undefined;
// Read buffers on demand, including unsaved changes. Never use the foreground
// workspace's editorTabs.getEditor() when a background engine requests context.
desktop.onContextRequest((projectId, query) => {
  const state =
    projectId === activeProjectId
      ? { tabs: editorTabs.getTabs(), activeTab: editorTabs.getActiveTab(), groups: editorTabs.getGroupsState() }
      : editorTabs.getProjectState(projectId);
  if (!state) return {};
  if (query.kind === "open") {
    return { open: state.tabs.map((tab) => tab.model.uri.toString()) };
  }
  const group = getEditorGroup(state.groups, state.groups.activeGroupId);
  const model = state.tabs.find((tab) => tab.path === group?.activePath)?.model;
  if (query.kind === "current" && model) {
    return {
      current: {
        path: model.uri.toString(),
        contents: model.getValue(),
        isUntitled: false,
      },
    };
  }
  if (query.kind === "problems") {
    const resource = query.fileUri
      ? state.tabs.find((tab) => tab.model.uri.toString() === query.fileUri)
          ?.model.uri
      : model?.uri;
    if (!resource) return {};
    return {
      problems: monaco.editor
        .getModelMarkers({ resource, take: 100 })
        .filter((m) => m.severity >= monaco.MarkerSeverity.Warning)
        .map((m) => ({
          filepath: resource.toString(),
          message: m.message,
          range: {
            start: {
              line: m.startLineNumber - 1,
              character: m.startColumn - 1,
            },
            end: { line: m.endLineNumber - 1, character: m.endColumn - 1 },
          },
        })),
    };
  }
  return {};
});

registerInlineCompletions({
  monaco,
  desktop,
  editorTabs,
  getActiveProjectId: () => activeProjectId,
});

let chatBoundsFrame = 0;
function syncChatBounds() {
  if (chatBoundsFrame) return;
  chatBoundsFrame = requestAnimationFrame(() => {
    chatBoundsFrame = 0;
    syncChatBoundsNow();
  });
}
function syncChatBoundsNow() {
  for (const button of document.querySelectorAll(
    "[data-command][aria-controls]",
  )) {
    const panel = byId(button.getAttribute("aria-controls")!);
    const expanded = panel ? panel.checkVisibility() : false;
    button.setAttribute("aria-expanded", String(expanded));
    button.setAttribute("aria-pressed", String(expanded));
  }
  const settingsMainEl = settingsPanel.getSettingsMain();
  const slot = settingsMainEl.dataset.tab ? settingsMainEl : chatSlot;
  const rect = slot.getBoundingClientRect();
  if (!byId("palette").hidden) palette.renderPalette();
  const bounds = {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
  desktop.layout(bounds);
  if (!diffHost.hidden) diffEditor?.layout();
}

async function switchProject(state: ProjectState) {
  if (state.activeId !== activeProjectId) {
    editorTabs.cancelNavigationTimer();
    editorTabs.recordCurrentNavigation();
    reviewWiring.saveViewState();
    for (const group of listEditorGroups(editorTabs.getGroupsState())) {
      editorTabs.saveGroupViewState(group.id);
    }
    if (!settingsPanel.isSettingsHidden()) settingsPanel.setOverlay(undefined, true);
    if (activeProjectId) {
      reviewWiring.rememberTabs();
      editorTabs.saveCurrentProject(activeProjectId);
    }
    editorTabs.clearGroupViewModels();
  }
  if (state.activeId === activeProjectId) {
    editorTabs.pruneProjectTabs(state);
    reviewWiring.syncReviews(state.reviewState);
    planning.syncPlanPanel(state.planState);
    return;
  }
  activeProjectId = state.activeId;
  explorer.clearOpenDirs();
  palette.resetWorkspaceSearch();
  gitWiring.resetGit();
  diagnostics.clearRuntimeProblems();
  terminalPanel.resetTerminals();
  settingsPanel.reconnectChannels(activeProjectId);
  reviewWiring.resetForProject(state.reviewState);
  planning.syncPlanPanel(state.planState);
  editorTabs.restoreProject(activeProjectId);
  gitWiring.closeGitDiff();
  diagnostics.updateProblemsBadge();
  editorTabs.pruneProjectTabs(state);
  app.classList.toggle("home", !activeProjectId);
  editorTabs.syncEditorGroupLayout();
  editorTabs.syncAllGroupViews();
  reviewWiring.renderReview();
  if (!activeProjectId) {
    if (openPanel === "terminal") showPanel(null);
    editorTabs.setWorkspacePath("");
    document.title = "Continue";
    tree.replaceChildren();
    desktop.watchDirs([]);
    await Promise.all([workspace.renderRecent(), settingsPanel.refreshWelcomeModels()]);
    return;
  }
  const info = await desktop.info();
  if (state.activeId !== activeProjectId) return;
  editorTabs.setWorkspacePath(info.path);
  document.title = info.name + " - Continue";
  byId("workspace-name").textContent = info.name;
  const branch = byId("branch");
  branch.hidden = !info.branch;
  branch.textContent = info.branch;
  await explorer.renderDir(".", tree, 0);
  if (state.activeId !== activeProjectId) return;
  explorer.watchOpenDirs();
  void gitWiring.refreshGit();
  if (openPanel === "terminal") terminalPanel.focusTerminal();
  syncChatBounds();
}

type SidebarPanel = "explorer" | "git";
let sidebarPanel: SidebarPanel | null = "explorer";

function setSidebarPanel(next: SidebarPanel | null) {
  sidebarPanel = next;
  gitWiring.setVisible(next === "git");
  byId("git-panel").hidden = next !== "git";
  byId("tree").hidden = next !== "explorer";
  const title = document.querySelector<HTMLElement>("#explorer .section-title");
  if (title) title.hidden = next !== "explorer";
  app.classList.toggle("no-explorer", next === null);
  split.setExplorerVisible(next !== null);
  for (const [command, panel] of [
    ["toggle-explorer", "explorer"],
    ["toggle-git", "git"],
  ] as const) {
    const button = document.querySelector<HTMLButtonElement>(
      `[data-command="${command}"]`,
    );
    const active = next === panel;
    button?.setAttribute("aria-expanded", String(active));
    button?.setAttribute("aria-pressed", String(active));
  }
  if (gitWiring.isVisible()) void gitWiring.refreshGit();
  gitWiring.renderGit();
  syncChatBounds();
}

function toggleGit(force?: boolean) {
  if (force === true) return setSidebarPanel("git");
  if (force === false)
    return setSidebarPanel(sidebarPanel === "git" ? "explorer" : sidebarPanel);
  setSidebarPanel(sidebarPanel === "git" ? null : "git");
}

function toggleExplorer() {
  setSidebarPanel(sidebarPanel === "explorer" ? null : "explorer");
}

/**
 * Terminal panel (3E). The renderer only sends requests; main
 * (ShellRunManager -> processExecution) validates, confines cwd,
 * caps output/time, and — for raw shell — asks for explicit per-run
 * confirmation natively. Nothing here can grant or remember approval.
 */
function markerProblems(): ProblemDiagnostic[] {
  return editorTabs.getTabs().flatMap((tab) =>
    monaco.editor.getModelMarkers({ resource: tab.model.uri }).map((marker) => ({
      source:
        marker.source === "ts" ||
        marker.source === "typescript" ||
        (marker.code !== undefined &&
          /^\d+$/.test(
            typeof marker.code === "string"
              ? marker.code
              : String(marker.code.value),
          ))
          ? "Type"
          : marker.source
            ? marker.source
            : "Lint",
      severity:
        marker.severity === monaco.MarkerSeverity.Error
          ? ("error" as const)
          : marker.severity === monaco.MarkerSeverity.Warning
            ? ("warning" as const)
            : ("info" as const),
      message: marker.code
        ? `${typeof marker.code === "string" ? marker.code : marker.code.value}: ${marker.message}`
        : marker.message,
      file: tab.path,
      line: marker.startLineNumber,
      column: marker.startColumn,
      detail: `${tab.path}:${marker.startLineNumber}:${marker.startColumn} ${marker.message}`,
    })),
  );
}
function showTerminalNeedsProjectHint() {
  const hint = document.getElementById("welcome-terminal-hint");
  if (hint) {
    hint.textContent =
      "Terminal needs an open folder: open one first, then use the Terminal tab at the bottom or Ctrl ` to run commands in that workspace.";
    hint.classList.add("attention");
  }
  byId<HTMLButtonElement>("welcome-open")?.focus();
}

type PanelTab = "terminal" | "logs" | "problems" | "plan" | "plan-execution";
let openPanel: PanelTab | null = null;

function showPanel(next: PanelTab | null) {
  if (next === "terminal" && !activeProjectId) {
    openPanel = "terminal";
    for (const tab of panelTabs) {
      const selected = tab.dataset.panel === "terminal";
      tab.setAttribute("aria-selected", String(selected));
      byId(`panel-${tab.dataset.panel}`).hidden = !selected;
    }
    app.classList.add("panel-open");
    syncChatBounds();
    void desktop.openFolderPath("").catch((error) => {
      byId("terminal-panes").textContent = String(
        error?.message ?? error,
      );
    });
    return;
  }
  openPanel = next;
  for (const tab of panelTabs) {
    const selected = tab.dataset.panel === next;
    tab.setAttribute("aria-selected", String(selected));
    byId(`panel-${tab.dataset.panel}`).hidden = !selected;
  }
  app.classList.toggle("panel-open", next !== null);
  syncChatBounds();
  if (next === "terminal") {
    terminalPanel.focusTerminal();
  } else if (next === "logs") {
    void diagnostics.refreshLogs(true);
  } else if (next === "problems") {
    diagnostics.renderProblems();
  } else if (next === "plan-execution") {
    void planning.refreshManagedPlans(true);
  }
}

function togglePanel(tab: PanelTab) {
  showPanel(openPanel === tab ? null : tab);
}

function wirePanel() {
  for (const tab of panelTabs) {
    tab.onclick = () => togglePanel(tab.dataset.panel as PanelTab);
  }
  byId("panel-close").onclick = () => showPanel(null);
  diagnostics.wireDiagnosticsPanel();
}

function chatCommand(messageType: string, data: unknown = undefined) {
  settingsPanel.closeOverlays();
  desktop.sendToChat(messageType, data);
}

function focusNextPane() {
  if (!activeProjectId || settingsPanel.isOverlayOpen()) return;
  const activeGroupTabs =
    editorTabs.getGroupTabsEl(editorTabs.getGroupsState().activeGroupId) ?? tabsEl;
  const panes = [
    { host: tree, target: tree.querySelector<HTMLElement>(".node") },
    {
      host: activeGroupTabs,
      target: activeGroupTabs.querySelector<HTMLElement>(".tab.active"),
    },
    {
      host: byId("editor-pane"),
      target: diffHost.checkVisibility()
        ? diffEditor
        : editorHost.checkVisibility()
          ? editorTabs.getActiveTab() && editorTabs.getEditor()
          : undefined,
    },
  ].filter(
    ({ host, target }) =>
      target &&
      host.checkVisibility() &&
      (!(target instanceof HTMLElement) || target.checkVisibility()),
  );
  const current = document.hasFocus()
    ? panes.findIndex(({ host }) => host.contains(document.activeElement))
    : -1;
  const next = panes[current + 1]?.target;
  desktop.sendToChat("desktop/focusSettings", next ? "navigation" : "content");
  if (next) next.focus();
  else desktop.sendToChat("focusContinueInputWithoutClear", undefined);
}

function runShortcut(command: string) {
  const inProject = !!activeProjectId;
  const actions: Record<string, () => unknown> = {
    "open-folder": () => workspace.showOpenFolder(),
    "close-folder": async () => {
      settingsPanel.closeOverlays();
      const state = await desktop.projects();
      const project = state.projects.find((p) => p.id === state.activeId);
      if (project) void workspace.closeFolder(project);
    },
    "close-tab-or-folder": async () => {
      const tab = editorTabs.getActiveTab();
      if (tab) {
        void editorTabs.closeTab(tab);
        return;
      }
      const state = await desktop.projects();
      const project = state.projects.find((p) => p.id === state.activeId);
      if (project) void workspace.closeFolder(project);
    },
    palette: palette.openPalette,
    "quick-open": palette.openQuickOpen,
    settings: settingsPanel.openSettings,
    "ssh-models": () => {
      void settingsPanel.openSettings();
      byId("server-ssh").click();
    },
    "toggle-theme": () => desktop.toggleTheme(),
    "new-chat": () => inProject && chatCommand("newSession"),
    history: () =>
      inProject &&
      chatCommand("navigateTo", { path: "/history", toggle: true }),
    "toggle-explorer": () => inProject && toggleExplorer(),
    "toggle-git": () => inProject && toggleGit(),
    "toggle-terminal": () => togglePanel("terminal"),
    "next-pane": focusNextPane,
    "show-logs": diagnostics.showLogs,
  };
  void actions[command]?.();
}

async function init() {
  const showExplorer = window.innerWidth >= 1100;
  sidebarPanel = showExplorer ? "explorer" : null;
  app.classList.toggle("no-explorer", !showExplorer);
  split = mountWorkspaceSplit(
    byId("workspace-split"),
    { explorer: byId("explorer"), editor: byId("editor-pane"), chat: chatSlot },
    showExplorer,
  );
  setSidebarPanel(sidebarPanel);
  editorTabs.initializeEditorGroupWorkbench();
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "[data-command]",
  )) {
    button.onclick = () => runShortcut(button.dataset.command!);
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "#workspace-nav [data-config-tab]",
  )) {
    button.onclick = () =>
      void settingsPanel.openSettings(
        settingsPanel.getSettingsButtons().find(
          (item) => item.dataset.configTab === button.dataset.configTab,
        )!,
      );
  }
  settingsPanel.wireSettings();
  palette.wirePalette();
  terminalPanel.wireShellPanel();
  wirePanel();
diagnostics.installProblemCapture();
  explorer.wireExplorerOperations();
  monaco.editor.onDidChangeMarkers(() => {
    if (openPanel === "problems") diagnostics.renderProblems();
  });
  byId("home").onclick = () => void desktop.activate(null);
  byId("welcome-open").onclick = () => void workspace.showOpenFolder();
  byId("welcome-settings").onclick = () => void settingsPanel.openSettings();
  byId("menu-file").onclick = () => {
    const menu = byId("file-menu");
    menu.hidden = !menu.hidden;
    byId("menu-file").setAttribute("aria-expanded", String(!menu.hidden));
  };
  byId("file-menu-open").onclick = () => void workspace.showOpenFolder();
  byId("file-menu-close").onclick = () => runShortcut("close-folder");
  byId("file-menu-settings").onclick = () => {
    settingsPanel.closeOverlays();
    void settingsPanel.openSettings();
  };
  workspace.wireFolderBrowser();
  for (const overlay of settingsPanel.getOverlays()) {
    overlay.onclick = (event) => {
      if (event.target === overlay) {
        settingsPanel.closeOverlays();
      }
    };
  }
  document
    .querySelectorAll<HTMLElement>(".close-overlay")
    .forEach((button) => (button.onclick = settingsPanel.closeOverlays));
  document.addEventListener("click", (event) => {
    const menu = byId("file-menu");
    if (menu.hidden) return;
    const target = event.target as Node;
    if (menu.contains(target) || byId("menu-file").contains(target)) return;
    menu.hidden = true;
    byId("menu-file").setAttribute("aria-expanded", "false");
  });
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape") return;
      const dismiss = document.querySelector<HTMLButtonElement>(
        ".gentle-card-dismiss",
      );
      if (dismiss) {
        event.preventDefault();
        event.stopPropagation();
        dismiss.click();
        return;
      }
      const menu = byId("file-menu");
      if (!menu.hidden) {
        event.preventDefault();
        event.stopPropagation();
        menu.hidden = true;
        byId("menu-file").setAttribute("aria-expanded", "false");
        return;
      }
      if (!settingsPanel.isOverlayOpen()) return;
      event.preventDefault();
      event.stopPropagation();
      const edit = byId<HTMLDetailsElement>("provider-add");
      if (!settingsPanel.isSettingsHidden() && edit.open) {
        settingsPanel.resetProviderForm();
        edit.open = false;
        return;
      }
      const search = byId<HTMLInputElement>("settings-search");
      if (!settingsPanel.isSettingsHidden() && search.value) {
        search.value = "";
        settingsPanel.applySettingsSearch("");
        return;
      }
      settingsPanel.closeOverlays();
    },
    true,
  );
  window.addEventListener("keydown", (event) => {
    const target = event.target as Node;
    const inEditorNavigation =
      byId("editor-pane").contains(target) ||
      tree.contains(target) ||
      tabsEl.contains(target);
    if (
      activeProjectId &&
      !settingsPanel.isOverlayOpen() &&
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key === "\\" &&
      inEditorNavigation
    ) {
      event.preventDefault();
      event.stopPropagation();
      editorTabs.splitEditorGroup("horizontal");
      return;
    }
    if (
      activeProjectId &&
      !settingsPanel.isOverlayOpen() &&
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "p" &&
      inEditorNavigation
    ) {
      event.preventDefault();
      event.stopPropagation();
      void palette.openQuickOpen();
    }
    if (
      activeProjectId &&
      !settingsPanel.isOverlayOpen() &&
      (event.ctrlKey || event.metaKey) &&
      event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "f" &&
      inEditorNavigation
    ) {
      event.preventDefault();
      event.stopPropagation();
      palette.openWorkspaceSearch();
      return;
    }
    if (
      activeProjectId &&
      !settingsPanel.isOverlayOpen() &&
      (event.ctrlKey || event.metaKey) &&
      event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "m" &&
      inEditorNavigation
    ) {
      event.preventDefault();
      event.stopPropagation();
      showPanel("problems");
    }
    if (
      activeProjectId &&
      !settingsPanel.isOverlayOpen() &&
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      inEditorNavigation &&
      (event.key === "ArrowLeft" || event.key === "ArrowRight")
    ) {
      event.preventDefault();
      event.stopPropagation();
      editorTabs.navigateHistory(event.key === "ArrowLeft" ? "back" : "forward");
    }
  });

  const settleReview = reviewWiring.settleReview;
  byId("hide-review").onclick = reviewWiring.hideReview;

  byId("accept").onclick = () => settleReview(true);
  byId("reject").onclick = () => settleReview(false);
  byId("previous-change").onclick = () => reviewWiring.goToChange(-1);
  byId("next-change").onclick = () => reviewWiring.goToChange(1);
  byId("reject-change").onclick = reviewWiring.rejectCurrentChange;
  byId("accept-change").onclick = reviewWiring.acceptCurrentChange;
  byId("undo-change").onclick = reviewWiring.undoRejectedChange;

  const reviewShortcuts: Record<string, () => void> = {
    "Alt+ArrowUp": () => reviewWiring.goToChange(-1),
    "Alt+ArrowDown": () => reviewWiring.goToChange(1),
    "Alt+Backspace": reviewWiring.rejectCurrentChange,
    "Ctrl+z": reviewWiring.undoRejectedChange,
    "Ctrl+Shift+Backspace": () => settleReview(false),
    "Ctrl+Enter": () => settleReview(true),
  };
  window.addEventListener(
    "keydown",
    (event) => {
      const inReview =
        event.target === document.body ||
        byId("editor-pane").contains(event.target as Node);
      if (!reviewWiring.getReview() || !inReview || settingsPanel.isOverlayOpen()) return;
      const keys = [
        (event.ctrlKey || event.metaKey) && "Ctrl",
        event.altKey && "Alt",
        event.shiftKey && "Shift",
        event.key,
      ];
      const run = reviewShortcuts[keys.filter(Boolean).join("+")];
      if (!run) return;
      event.preventDefault();
      event.stopPropagation();
      run();
    },
    true,
  );

  desktop.onOpenFile(({ filepath, txId }) => void editorTabs.openFile(filepath, txId));
  setInterval(() => {
    const tab = editorTabs.getActiveTab();
    if (!tab?.planPreview || reviewWiring.getReview()) return;
    const projectId = activeProjectId;
    void desktop
      .read(tab.path)
      .then((content) => {
        if (
          projectId !== activeProjectId ||
          editorTabs.getActiveTab() !== tab ||
          content === tab.model.getValue()
        ) {
          return;
        }
        tab.model.setValue(content);
        tab.savedVersion = tab.model.getAlternativeVersionId();
        editorTabs.showPreview(tab);
        editorTabs.renderTabs();
      })
      .catch(() => undefined);
  }, 1000);
  desktop.onInsertText(editorTabs.insertText);
  byId("branch").onclick = () => toggleGit(true);
  window.addEventListener("focus", gitWiring.scheduleGitRefresh);
  desktop.onFilesChanged((dir) => {
    gitWiring.scheduleGitRefresh();
    const container =
      dir === "."
        ? tree
        : tree.querySelector<HTMLElement>(`[data-dir="${CSS.escape(dir)}"]`);
    if (container && !container.hidden && container.dataset.depth) {
      void explorer.renderDir(dir, container, Number(container.dataset.depth));
    }
  });
  desktop.onPlanState((state) => {
    planning.syncPlanPanel(state);
  });
  desktop.onModelState((state) => settingsPanel.onModelState(state));
  settingsPanel.wireSettingsPage();
  const menubar = byId("menubar");
  if (desktop.platform === "darwin") {
    menubar.hidden = true;
  } else {
    document.body.classList.add("custom-titlebar");
    for (const button of menubar.querySelectorAll("button")) {
      button.setAttribute("aria-haspopup", "menu");
      button.setAttribute("aria-expanded", "false");
      button.onclick = () => {
        for (const other of menubar.querySelectorAll("button")) {
          other.setAttribute("aria-expanded", String(other === button));
        }
        if (button.id === "menu-file") {
          const menu = byId("file-menu");
          menu.hidden = !menu.hidden;
          button.setAttribute("aria-expanded", String(!menu.hidden));
          return;
        }
        const rect = button.getBoundingClientRect();
        desktop.popupMenu(button.textContent ?? "", rect.left, rect.bottom);
        window.setTimeout(
          () => button.setAttribute("aria-expanded", "false"),
          300,
        );
      };
    }
  }
  desktop.onApplyState((state) => {
    if (state.workspaceId && state.workspaceId !== activeProjectId) {
      return; // another project's edit; it replays on activate
    }
    if (state.status === "done" || !state.status) {
      reviewWiring.showReview(state);
    } else if (state.status === "closed") {
      reviewWiring.closeReview(state);
    }
  });
  desktop.onCommand(runShortcut);
  desktop.onProjects((state) => {
    workspace.renderProjectTabs(state);
    void switchProject(state);
  });

  const boundsObserver = new ResizeObserver(syncChatBounds);
  boundsObserver.observe(app);
  boundsObserver.observe(chatSlot);
  boundsObserver.observe(byId("editor-pane"));
  boundsObserver.observe(settingsPanel.getSettingsMain());
  const state = await desktop.projects();
  workspace.renderProjectTabs(state);
  activeProjectId = "";
  await switchProject(state);
  syncChatBounds();
  setInterval(() => void settingsPanel.refreshWelcomeModels(), 15000);
}

void init();
