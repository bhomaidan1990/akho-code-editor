import type {
  ApplyState,
  ChatModel,
  ChatModels,
  HostApi,
  GitFileChange,
  GitRequest,
  GitResult,
  GitState,
  ModelState,
  PlaintextSecretInfo,
  PlanPanelState,
  ProjectState,
  ProviderInfo,
  ReviewState,
  ShellOutcome,
  SshConnection,
  WorkspaceSearchResult,
} from "./hostApi";
import { createHostApi } from "./hostApi";
import * as monaco from "monaco-editor/editor";
import "monaco-editorTabs.getEditor()/features/register.all";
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

import "./workbench.css";
import { completionEndColumn } from "./autocomplete";
import { byId, element } from "./dom";
import { createDiagnostics } from "./diagnostics";
import { createPalette, type PaletteCommand } from "./palette";
import { createTerminalPanel } from "./terminalPanel";
import { createGitWiring } from "./gitWiring";
import { createReviewWiring } from "./reviewWiring";
import { createExplorer } from "./explorer";
import { createWorkspace } from "./workspace";
import { createSettingsPanel } from "./settingsPanel";
import { createPlanning } from "./planning";
import { createEditorTabs } from "./editorTabs";
import { askGentle, askGentleInput, noticeGentle, type GentleChoice } from "./gentle";
import {
  DEFAULT_EDITOR_PREFERENCES,
  readEditorPreferences,
  writeEditorPreferences,
  type EditorPreferences,
} from "./editorPreferences";
import { workerFileForLabel } from "./monacoWorkers";
import {
  activateEditorGroup,
  addEditorTab,
  closeEditorGroup,
  closeEditorTab,
  createEditorGroupsState,
  focusNextEditorGroup,
  getEditorGroup,
  groupsContainingTab,
  listEditorGroups,
  moveEditorTab,
  resizeEditorSplit,
  splitActiveEditorGroup,
  type EditorGroupsState,
} from "./editorGroups";
import { EditorGroupViewStateStore } from "./editorGroupViewState";
import {
  NavigationHistory,
  type NavigationLocation,
} from "./navigationHistory";
import { fileIcon, folderIcon } from "./icons";
import {
  dedupeLocalTitle,
  formatEndpointDisplay,
  isPlaceholderModelAlias,
  modelDisplayName,
  modelDisplayNames,
  scrubPlaceholderAliases,
  sidebarModelLocation,
  type ModelIdentity,
} from "./modelLocation";
import {
  sshApprovalNotice,
  sshStatusDetail,
  sshToggleLabel,
  toggleSshMachine,
} from "./sshStatus";
import {
  collectModelOverrides,
  mergeOverrideRowValues,
  modelsForOverrideRows,
  type OverrideRowValues,
} from "./modelOverrides";
import { renderPdf } from "./pdfPreview";
import {
  OllamaParallelLoadGate,
  OllamaParallelSaveGate,
  ollamaParallelErrorStatus,
  ollamaParallelLoadStatus,
  ollamaParallelResultMatches,
  ollamaParallelSaveStatus,
  validateOllamaParallelSettings,
} from "./ollamaParallelSettings.ts";
import {
  isManagedPlanPath,
  managedPlanDeleteWarning,
  managedPlanRelativePath,
  planMarkdownStatus,
  renderPlanPreview,
} from "./planPreview";
import { renderPlanPanel } from "./planPanel";
import { reviewKey, saveTab, sessionReviews, type Tab } from "./review";
import {
  collectWorkspaceFiles,
  filterSettings,
  filterWorkspaceFiles,
} from "./searchSettings";
import { parseArgvInput } from "./shellPanelInput";
import {
  addProblem,
  ansiSegments,
  filterLogEntries,
  formatLogEntries,
  logSegments,
  logSources,
  parseLogEntries,
  type LogEntry,
  type LogSeverity,
  matchProblemsInText,
  problemCounts,
  replaceProblemsBySource,
  toolStatusProblems,
  type ProblemDiagnostic,
} from "./problems";
import { gitBadgeCount, refreshedGitDiff, renderGitPanel } from "./gitPanel";
import {
  mountEditorGroupLayout,
  mountWorkspaceSplit,
  type EditorGroupLayout,
  type WorkspaceSplit,
} from "./workspaceSplit";
import { savedLine } from "./settingsStatus";
import {
  explorerAncestorDirectories,
  explorerChildPath,
  explorerDirectoryForEntry,
  explorerParentDirectory,
  isSingleFileName,
} from "./explorerFileOperations";
import {
  McpNoticeStore,
  mcpNoticeAutoDismissMs,
  type McpNotice,
} from "./mcpNotices";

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

json.jsonDefaults.setDiagnosticsOptions({ validate: true });
css.cssDefaults.setDiagnosticsOptions({ validate: true });
css.scssDefaults.setDiagnosticsOptions({ validate: true });
css.lessDefaults.setDiagnosticsOptions({ validate: true });
void html;
for (const defaults of [
  typescript.typescriptDefaults,
  typescript.javascriptDefaults,
]) {
  defaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
  });
  defaults.setCompilerOptions({
    ...defaults.getCompilerOptions(),
    allowJs: true,
    checkJs: false,
    strict: false,
    noEmit: true,
    skipLibCheck: true,
  });
  defaults.setModeConfiguration({
    ...defaults.modeConfiguration,
    hovers: false,
    definitions: false,
    references: false,
    rename: false,
    codeActions: false,
    documentRangeFormattingEdits: false,
    diagnostics: true,
  });
}

self.MonacoEnvironment = {
  getWorker: (_moduleId: string, label: string) =>
    new Worker(new URL(`./${workerFileForLabel(label)}`, location.href)),
};

monaco.editor.defineTheme("continue-dark", {
  base: "vs-dark",
  inherit: true,
  rules: [],
  colors: {
    "editorTabs.getEditor().background": "#0f1115",
    "editorTabs.getEditor().lineHighlightBackground": "#151920",
    "editorLineNumber.foreground": "#4a5163",
    "editorLineNumber.activeForeground": "#8b93a7",
    "editorGutter.background": "#0f1115",
    "diffEditor.insertedTextBackground": "#3ecf8e22",
    "diffEditor.removedTextBackground": "#f26d6d22",
    "diffEditor.insertedLineBackground": "#3ecf8e14",
    "diffEditor.removedLineBackground": "#f26d6d14",
    "scrollbarSlider.background": "#262c3880",
  },
});

monaco.editor.defineTheme("continue-light", {
  base: "vs",
  inherit: true,
  rules: [],
  colors: {
    "editorTabs.getEditor().background": "#f6f7fb",
    "editorTabs.getEditor().lineHighlightBackground": "#eef0f6",
    "editorLineNumber.foreground": "#a0a7b8",
    "editorLineNumber.activeForeground": "#4a5163",
    "editorGutter.background": "#f6f7fb",
    "diffEditor.insertedTextBackground": "#1f9d6326",
    "diffEditor.removedTextBackground": "#d6454526",
    "diffEditor.insertedLineBackground": "#1f9d6314",
    "diffEditor.removedLineBackground": "#d6454514",
    "scrollbarSlider.background": "#c3c9d680",
  },
});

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

const app = byId<HTMLDivElement>("app");
const chatSlot = byId("chat-slot");
const editorHost = byId<HTMLDivElement>("editorTabs.getEditor()");
const diffHost = byId<HTMLDivElement>("diff-editorTabs.getEditor()");
const tabsEl = byId<HTMLDivElement>("tabs");
const reviewBar = byId<HTMLDivElement>("review-bar");
const tree = byId("tree");
const panelTabs = Array.from(
  document.querySelectorAll<HTMLButtonElement>("[data-panel]"),
);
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

monaco.languages.registerInlineCompletionsProvider(
  { scheme: "file" },
  {
    async provideInlineCompletions(model, position, context, token) {
      if (!activeProjectId || model !== editorTabs.getActiveTab()?.model) return { items: [] };
      const suggestion = context.selectedSuggestionInfo;
      const [completion] = await desktop.complete(activeProjectId, {
        isUntitledFile: false,
        completionId: crypto.randomUUID(),
        filepath: model.uri.toString(),
        pos: { line: position.lineNumber - 1, character: position.column - 1 },
        recentlyVisitedRanges: [],
        recentlyEditedRanges: [],
        manuallyPassFileContents: model.getValue(
          monaco.editor.EndOfLinePreference.LF,
        ),
        selectedCompletionInfo: suggestion && {
          text: suggestion.text,
          range: {
            start: {
              line: suggestion.range.startLineNumber - 1,
              character: suggestion.range.startColumn - 1,
            },
            end: {
              line: suggestion.range.endLineNumber - 1,
              character: suggestion.range.endColumn - 1,
            },
          },
        },
      });
      if (!completion || token.isCancellationRequested) return { items: [] };
      const { text: insertText, replaces } = completion;
      if (replaces) {
        const endLine = replaces.startLine + replaces.text.split("\n").length;
        const range = model.validateRange(
          new monaco.Range(
            replaces.startLine + 1,
            1,
            endLine,
            Number.MAX_SAFE_INTEGER,
          ),
        );
        const current = model.getValueInRange(
          range,
          monaco.editor.EndOfLinePreference.LF,
        );
        if (current !== replaces.text || insertText === current) {
          return { items: [] };
        }
        return { items: [{ insertText, range, isInlineEdit: true }] };
      }
      if (!insertText) return { items: [] };
      return {
        items: [
          {
            insertText,
            range: new monaco.Range(
              position.lineNumber,
              position.column,
              position.lineNumber,
              completionEndColumn(
                insertText,
                model.getLineContent(position.lineNumber),
                position.column,
              ),
            ),
          },
        ],
      };
    },
    disposeInlineCompletions() {},
  },
);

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

async function commandsFor(): Promise<PaletteCommand[]> {
  const [state, recent] = await Promise.all([
    desktop.projects(),
    desktop.recent(),
  ]);
  const active = state.projects.find((p) => p.id === state.activeId);
  const inProject = !!active;
  return [
    {
      label: "Open Folder...",
      hint: "Ctrl O",
      run: () => workspace.showOpenFolder(),
    },
    {
      label: "Close Folder",
      hint: active
        ? (active.displayPath ?? active.hostPath ?? active.path)
        : "No folder open",
      disabled: !active,
      run: () => {
        if (active) void workspace.closeFolder(active);
      },
    },
    ...(inProject
      ? [
          {
            label: "New Chat",
            hint: "Ctrl N",
            run: () => chatCommand("newSession"),
          },
          {
            label: "Chat History",
            hint: "Ctrl H",
            run: () =>
              chatCommand("navigateTo", { path: "/history", toggle: true }),
          },
          ...settingsPanel.getSettingsButtons()
            .filter((button) => button.dataset.configTab)
            .map((button) => ({
              label: button.textContent!.trim(),
              run: () => settingsPanel.openSettings(button),
            })),
          { label: "Toggle Explorer", hint: "Ctrl B", run: toggleExplorer },
        ]
      : []),
    ...(inProject
      ? [
          {
            label: "Search Workspace",
            hint: "Ctrl Shift F",
            run: palette.openWorkspaceSearch,
          },
          {
            label: "Problems",
            hint: "Ctrl Shift M",
            run: () => showPanel("problems"),
          },
          {
            label: "Back",
            hint: "Alt Left",
            run: () => editorTabs.navigateHistory("back"),
          },
          {
            label: "Forward",
            hint: "Alt Right",
            run: () => editorTabs.navigateHistory("forward"),
          },
          {
            label: "Toggle Word Wrap",
            run: () =>
              persistEditorPreferences({
                wordWrap: editorPreferences.wordWrap === "on" ? "off" : "on",
              }),
          },
          {
            label: "Toggle Minimap",
            run: () =>
              persistEditorPreferences({ minimap: !editorPreferences.minimap }),
          },
          {
            label: "Toggle Tab Size",
            hint: "2 / 4 spaces",
            run: () =>
              persistEditorPreferences({
                tabSize: editorPreferences.tabSize === 2 ? 4 : 2,
              }),
          },
          {
            label: "Increase Font Size",
            run: () =>
              persistEditorPreferences({
                fontSize: Math.min(22, editorPreferences.fontSize + 1),
              }),
          },
          {
            label: "Decrease Font Size",
            run: () =>
              persistEditorPreferences({
                fontSize: Math.max(11, editorPreferences.fontSize - 1),
              }),
          },
          {
            label: "Reset Editor Settings",
            run: () => persistEditorPreferences(DEFAULT_EDITOR_PREFERENCES),
          },

          {
            label: "Split Editor Right",
            hint: "Ctrl \\",
            run: () => editorTabs.splitEditorGroup("horizontal"),
          },
          {
            label: "Split Editor Down",
            run: () => editorTabs.splitEditorGroup("vertical"),
          },
          {
            label: "Move Tab to Next Group",
            run: () => editorTabs.moveActiveTabToNextGroup(),
          },
          {
            label: "Focus Next Group",
            run: () => editorTabs.focusEditorGroupRelative(1),
          },
          {
            label: "Focus Previous Group",
            run: () => editorTabs.focusEditorGroupRelative(-1),
          },
          {
            label: "Close Editor Group",
            run: () =>
              void editorTabs.closeEditorGroupById(editorTabs.getGroupsState().activeGroupId),
          },
          {
            label: "Quick Open",
            hint: "Ctrl P",
            run: palette.openQuickOpen,
          },
          {
            label: "Find",
            hint: "Ctrl F",
            run: () => void editorTabs.getEditor()?.getAction("actions.find")?.run(),
          },
          {
            label: "Replace",
            hint: "Ctrl H",
            run: () =>
              void editorTabs.getEditor()
                ?.getAction("editorTabs.getEditor().action.startFindReplaceAction")
                ?.run(),
          },
          {
            label: "Go to Line",
            hint: "Ctrl G",
            run: () => void editorTabs.getEditor()?.getAction("editorTabs.getEditor().action.gotoLine")?.run(),
          },
          {
            label: "Go to Symbol in File",
            hint: "Ctrl Shift O",
            run: () =>
              void editorTabs.getEditor()?.getAction("editorTabs.getEditor().action.quickOutline")?.run(),
          },
          {
            label: "Go to Definition",
            hint: "F12",
            run: () =>
              void editorTabs.getEditor()?.getAction("editorTabs.getEditor().action.revealDefinition")?.run(),
          },
          {
            label: "Peek Definition",
            hint: "Alt F12",
            run: () =>
              void editorTabs.getEditor()?.getAction("editorTabs.getEditor().action.peekDefinition")?.run(),
          },
          {
            label: "Find References",
            hint: "Shift F12",
            run: () =>
              void editorTabs.getEditor()?.getAction("editorTabs.getEditor().action.goToReferences")?.run(),
          },
          {
            label: "Rename Symbol",
            hint: "F2",
            run: () => void editorTabs.getEditor()?.getAction("editorTabs.getEditor().action.rename")?.run(),
          },
          {
            label: "Code Actions",
            hint: "Ctrl .",
            run: () => void editorTabs.getEditor()?.getAction("editorTabs.getEditor().action.quickFix")?.run(),
          },
          {
            label: "Format Document",
            hint: "Shift Alt F",
            run: () =>
              void editorTabs.getEditor()?.getAction("editorTabs.getEditor().action.formatDocument")?.run(),
          },
        ]
      : []),
    {
      label: "Toggle Terminal",
      hint: inProject ? "Ctrl `" : "Open a folder first",
      run: () => togglePanel("terminal"),
    },
    { label: "Model Servers", hint: "Ctrl ,", run: settingsPanel.openSettings },
    { label: "Show Logs", run: diagnostics.showLogs },
    { label: "Home", run: () => desktop.activate(null) },
    ...recent
      .filter(
        (r) =>
          r.exists &&
          !state.projects.some(
            (p) => (p.displayPath ?? p.hostPath ?? p.path) === r.path,
          ),
      )
      .map((r) => ({
        label: `Open ${r.name}`,
        hint: r.path,
        run: () => workspace.openFolderEntry(r.path),
      })),
  ];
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
  byId("hide-reviewWiring.getReview()").onclick = reviewWiring.hideReview;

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
