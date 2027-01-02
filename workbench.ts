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
    await openFile(file);
    if (line && editor?.getModel()) {
      editor.setPosition({ lineNumber: line, column: column ?? 1 });
      editor.revealLineInCenter(line);
      editor.focus();
    }
  },
  onMarkersChanged: (listener) => {
    monaco.editor.onDidChangeMarkers(listener);
  },
});
const palette = createPalette({
  desktop,
  commandsFor: () => commandsFor(),
  openFile: (path) => openFile(path),
  openFileAt: async (path, line) => {
    await openFile(path);
    if (editor?.getModel()) {
      editor.setPosition({ lineNumber: line, column: 1 });
      editor.revealLineInCenter(line);
      editor.focus();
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
    monaco.editor.createModel(text, languageFor(path)),
  showDiffModels: (models) => {
    if (!diffEditor) {
      diffEditor = monaco.editor.createDiffEditor(diffHost, {
        ...editorOptions,
        readOnly: true,
        ignoreTrimWhitespace: false,
        renderSideBySide: diffHost.clientWidth > 900,
      });
    }
    editorGroupHost.hidden = true;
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
  toRelative: (path) => toRelative(path),
  renderTabs: () => renderTabs(),
  syncAllGroupViews: () => syncAllGroupViews(),
  saveActiveGroupViewState: () =>
    saveGroupViewState(editorGroupsState.activeGroupId),
  focusEditor: () => editor?.focus(),
  getTabs: () => tabs,
  hosts: () => ({ editorGroupHost, diffHost, reviewBar }),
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
    monaco.editor.createModel(text, languageFor(path)),
});
const explorer = createExplorer({
  desktop,
  getTree: () => tree,
  getTabs: () => tabs,
  getGroupsState: () => editorGroupsState,
  closeTab: (tab, groupId) => closeTab(tab, groupId),
  openFile: (path) => openFile(path),
  refreshGit: () => gitWiring.refreshGit(),
  getActiveProjectId: () => activeProjectId,
  runShortcut: (command) => runShortcut(command),
  getPlanPanelState: () => planPanelState,
  syncPlanPanel: (state) => syncPlanPanel(state),
  refreshManagedPlans: (force) => refreshManagedPlans(force),
  removeManagedPlanPath: (path) => {
    managedPlanPaths = managedPlanPaths.filter((item) => item !== path);
  },
  renderTabs: () => renderTabs(),
});
const workspace = createWorkspace({
  desktop,
  setOverlay: (overlay) => settingsPanel.setOverlay(overlay),
  closeOverlays: () => settingsPanel.closeOverlays(),
  getActiveProjectId: () => activeProjectId,
  getTabs: () => tabs,
  getProjectTabs: (projectId) => projectTabs.get(projectId)?.tabs,
  isPlanRunning: () => planPanelState?.running === true,
});
const settingsPanel = createSettingsPanel({
  desktop,
  getActiveProjectId: () => activeProjectId,
  syncChatBounds: () => syncChatBounds(),
  showLogs: () => diagnostics.showLogs(),
  getApp: () => app,
  resetWorkspaceSearch: () => palette.resetWorkspaceSearch(),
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
    "editor.background": "#0f1115",
    "editor.lineHighlightBackground": "#151920",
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
    "editor.background": "#f6f7fb",
    "editor.lineHighlightBackground": "#eef0f6",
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
  for (const view of editorGroupViews.values())
    view.editor?.updateOptions(options);
  editor?.updateOptions(options);
  diffEditor?.updateOptions(options);
  monaco.editor.remeasureFonts();
}

void document.fonts
  .load("13px 'JetBrains Mono'")
  .then(() => monaco.editor.remeasureFonts());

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
let tabs: Tab[] = [];
let workspacePath = "";
let activeTab: Tab | undefined;
let split: WorkspaceSplit;
let activeProjectId: string | null = null;
interface EditorGroupView {
  pane: HTMLElement;
  tabsEl: HTMLDivElement;
  editorHost: HTMLDivElement;
  imagePreview: HTMLDivElement;
  image: HTMLImageElement;
  imageMeta: HTMLElement;
  pdfPreview: HTMLDivElement;
  binaryPreview: HTMLDivElement;
  binaryName: HTMLElement;
  planPreview: HTMLDivElement;
  emptyEditor: HTMLDivElement;
  editor?: monaco.editor.IStandaloneCodeEditor;
  currentPath?: string;
  pdfTab?: Tab;
  pdfDispose?: () => void;
}
const editorGroupViews = new Map<string, EditorGroupView>();
const editorGroupViewStates =
  new EditorGroupViewStateStore<monaco.editor.ICodeEditorViewState>();
let editorGroupHost: HTMLDivElement;
let reviewTabsEl: HTMLDivElement;
let editorGroupLayout: EditorGroupLayout | undefined;
let editorGroupTemplates:
  | Record<
      "tabs" | "editor" | "image" | "pdf" | "binary" | "plan" | "empty",
      HTMLDivElement
    >
  | undefined;
let editorGroupOriginalsUsed = false;
const projectTabs = new Map<
  string,
  { tabs: Tab[]; activeTab?: Tab; groups: EditorGroupsState }
>();
const navigationHistories = new Map<string, NavigationHistory>();
let navigationTimer: ReturnType<typeof setTimeout> | undefined;
let restoringNavigation = false;

function navigationHistory() {
  if (!activeProjectId) return undefined;
  let history = navigationHistories.get(activeProjectId);
  if (!history) {
    history = new NavigationHistory();
    navigationHistories.set(activeProjectId, history);
  }
  return history;
}

function recordCurrentNavigation() {
  if (
    restoringNavigation ||
    reviewWiring.getReview() ||
    !activeProjectId ||
    !activeTab ||
    !editor ||
    editor.getModel() !== activeTab.model
  ) {
    return;
  }
  const position = editor.getPosition();
  if (!position) return;
  navigationHistory()?.record({
    path: activeTab.path,
    groupId: editorGroupsState.activeGroupId,
    line: position.lineNumber,
    column: position.column,
  });
}

async function restoreNavigation(location: NavigationLocation | undefined) {
  const projectId = activeProjectId;
  if (!location || !projectId) return;
  if (navigationTimer) clearTimeout(navigationTimer);
  restoringNavigation = true;
  try {
    const groupId =
      location.groupId &&
      getEditorGroup(editorGroupsState, location.groupId)?.tabs.includes(
        location.path,
      )
        ? location.groupId
        : undefined;
    await openFile(location.path, undefined, groupId);
    if (projectId !== activeProjectId) return;
    const tab = tabs.find((candidate) => candidate.path === location.path);
    if (!tab || !editor || editor.getModel() !== tab.model) return;
    editor.setPosition({
      lineNumber: location.line,
      column: location.column,
    });
    editor.revealPositionInCenter({
      lineNumber: location.line,
      column: location.column,
    });
    editor.focus();
  } catch (error) {
    console.error("Failed to restore editor navigation", error);
  } finally {
    restoringNavigation = false;
  }
}

function navigateHistory(direction: "back" | "forward") {
  recordCurrentNavigation();
  const history = navigationHistory();
  if (!history) return;
  const location = direction === "back" ? history.back() : history.forward();
  void restoreNavigation(location);
}
/**
 * Pending edit reviews for the active project (PR-2.1): a queue, not
 * a single slot — a second proposed edit must not replace the first
 * in the UI while both transactions sit proposed in the DB.
 */
let editor: monaco.editor.IStandaloneCodeEditor | undefined;
let editorGroupsState: EditorGroupsState = createEditorGroupsState();
let diffEditor: monaco.editor.IStandaloneDiffEditor | undefined;
// Read buffers on demand, including unsaved changes. Never use the foreground
// workspace's editor when a background engine requests context.
desktop.onContextRequest((projectId, query) => {
  const state =
    projectId === activeProjectId
      ? { tabs, activeTab, groups: editorGroupsState }
      : projectTabs.get(projectId);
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
      if (!activeProjectId || model !== activeTab?.model) return { items: [] };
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

function languageFor(path: string) {
  const ext = "." + path.split(".").pop();
  return monaco.languages
    .getLanguages()
    .find((language) => language.extensions?.includes(ext))?.id;
}

function toRelative(path: string) {
  const plain = path.startsWith("file://")
    ? decodeURIComponent(new URL(path).pathname)
    : path;
  return (
    managedPlanRelativePath(plain) ??
    (plain.startsWith(workspacePath + "/")
      ? plain.slice(workspacePath.length + 1)
      : plain)
  );
}

function cloneWithoutIds<T extends HTMLElement>(node: T): T {
  const clone = node.cloneNode(true) as T;
  clone.removeAttribute("id");
  clone.querySelectorAll("[id]").forEach((item) => item.removeAttribute("id"));
  return clone;
}

function groupTab(path: string | undefined) {
  return path ? tabs.find((tab) => tab.path === path) : undefined;
}

function saveGroupViewState(groupId: string) {
  if (!activeProjectId) return;
  const group = getEditorGroup(editorGroupsState, groupId);
  const view = editorGroupViews.get(groupId);
  if (!group?.activePath || !view?.editor) return;
  const tab = groupTab(group.activePath);
  if (!tab || view.editor.getModel() !== tab.model) return;
  editorGroupViewStates.set(
    activeProjectId,
    groupId,
    tab.path,
    view.editor.saveViewState() ?? undefined,
  );
}

function setActiveEditorGroup(groupId: string, render = true) {
  if (groupId === editorGroupsState.activeGroupId) return;
  recordCurrentNavigation();
  saveGroupViewState(editorGroupsState.activeGroupId);
  editorGroupsState = activateEditorGroup(editorGroupsState, groupId);
  const group = getEditorGroup(editorGroupsState, groupId);
  const view = editorGroupViews.get(groupId);
  if (!group || !view?.editor) return;
  activeTab = groupTab(group.activePath);
  editor = view.editor;
  for (const [id, item] of editorGroupViews) {
    item.pane.classList.toggle("active-group", id === groupId);
  }
  if (render) renderTabs();
  if (activeTab) reportTab(activeTab, "opened");
  if (openPanel === "problems") diagnostics.renderProblems();
}

function showGroupPreview(view: EditorGroupView, tab: Tab | undefined) {
  const showImage = Boolean(tab?.imageDataUrl) && !reviewWiring.getReview();
  const pdf = !reviewWiring.getReview() && tab?.pdfData ? tab : undefined;
  if (view.pdfTab !== pdf) {
    view.pdfDispose?.();
    view.pdfTab = pdf;
    view.pdfDispose = pdf
      ? renderPdf(view.pdfPreview, pdf.pdfData!, pdf.path)
      : undefined;
  }
  view.imagePreview.hidden = !showImage;
  view.pdfPreview.hidden = !pdf;
  const binary = !reviewWiring.getReview() && tab?.binary ? tab : undefined;
  view.binaryPreview.hidden = !binary;
  if (binary) view.binaryName.textContent = binary.path;
  const plan = !reviewWiring.getReview() && tab?.planPreview ? tab : undefined;
  view.planPreview.hidden = !plan;
  if (plan) {
    view.planPreview.tabIndex = -1;
    view.planPreview.setAttribute(
      "aria-label",
      `Protected managed plan preview ${plan.path}`,
    );
  }
  if (plan) {
    const content = plan.model.getValue();
    const active = explorer.isActivePlanPath(plan.path);
    const running = active && planPanelState?.running === true;
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      hash = (hash * 31 + content.charCodeAt(i)) | 0;
    }
    const renderKey = `${plan.path}|${hash}|${active}|${running}`;
    if (view.planPreview.dataset.renderKey !== renderKey) {
      view.planPreview.dataset.path = plan.path;
      view.planPreview.dataset.renderKey = renderKey;
      view.planPreview.innerHTML = renderPlanPreview(content, {
        path: plan.path,
        active,
        running,
      });
    }
    const deleteButton =
      view.planPreview.querySelector<HTMLButtonElement>("[data-plan-delete]");
    if (deleteButton) {
      deleteButton.onclick = () =>
        void explorer.deleteManagedPlan(deleteButton.dataset.planDelete ?? plan.path);
    }
  }
  if (!plan) {
    delete view.planPreview.dataset.path;
    delete view.planPreview.dataset.renderKey;
    view.planPreview.replaceChildren();
  }
  view.editorHost.style.display =
    showImage || pdf || binary || plan ? "none" : "";
  view.emptyEditor.hidden = Boolean(tab);
  if (!showImage) {
    view.image.removeAttribute("src");
    view.imagePreview.classList.remove("zoomed");
  }
  if (showImage && tab && view.image.dataset.path !== tab.path) {
    view.image.dataset.path = tab.path;
    view.imagePreview.classList.remove("zoomed");
    view.image.src = tab.imageDataUrl!;
    view.image.alt = tab.path;
    view.image.onclick = () => view.imagePreview.classList.toggle("zoomed");
    view.image.onload = () => {
      view.imageMeta.textContent =
        tab.path +
        " · " +
        view.image.naturalWidth +
        "×" +
        view.image.naturalHeight +
        " · click to zoom";
    };
  }
}

function syncGroupView(groupId: string) {
  const group = getEditorGroup(editorGroupsState, groupId);
  const view = editorGroupViews.get(groupId);
  if (!group || !view?.editor) return;
  if (
    view.currentPath &&
    view.editor.getModel() &&
    view.editor.getModel() === groupTab(view.currentPath)?.model &&
    activeProjectId
  ) {
    editorGroupViewStates.set(
      activeProjectId,
      groupId,
      view.currentPath,
      view.editor.saveViewState() ?? undefined,
    );
  }
  const tab = groupTab(group.activePath);
  if (
    !tab ||
    tab.imageDataUrl ||
    tab.pdfData ||
    tab.binary ||
    tab.planPreview
  ) {
    if (view.editor.getModel()) view.editor.setModel(null);
  } else if (view.editor.getModel() !== tab.model) {
    view.editor.setModel(tab.model);
    view.editor.restoreViewState(
      activeProjectId
        ? (editorGroupViewStates.get(activeProjectId, groupId, tab.path) ??
            null)
        : null,
    );
  }
  view.currentPath = tab?.path;
  view.editor.updateOptions({ readOnly: Boolean(tab?.binary) });
  showGroupPreview(view, tab);
  if (groupId === editorGroupsState.activeGroupId) {
    activeTab = tab;
    editor = view.editor;
  }
}

function syncAllGroupViews() {
  for (const group of listEditorGroups(editorGroupsState)) {
    syncGroupView(group.id);
  }
  const group = getEditorGroup(
    editorGroupsState,
    editorGroupsState.activeGroupId,
  );
  const view = editorGroupViews.get(editorGroupsState.activeGroupId);
  activeTab = groupTab(group?.activePath);
  editor = view?.editor;
  renderTabs();
}

function createEditorGroupView(groupId: string): EditorGroupView {
  const isFirst = groupId === "group-1" && !editorGroupOriginalsUsed;
  if (!isFirst && !editorGroupTemplates) {
    throw new Error("The initial editor group is not mounted");
  }
  if (isFirst) editorGroupOriginalsUsed = true;
  const pane = document.createElement("section");
  pane.className = "editor-group-pane";
  pane.dataset.groupId = groupId;
  const header = element("div", "editor-group-header");
  const content = element("div", "editor-group-content");
  const templates = editorGroupTemplates!;
  const groupTabs = isFirst ? tabsEl : cloneWithoutIds(templates.tabs);
  const groupEditor = isFirst ? editorHost : cloneWithoutIds(templates.editor);
  const imagePreview = isFirst
    ? byId<HTMLDivElement>("image-preview")
    : cloneWithoutIds(templates.image);
  const pdfPreview = isFirst
    ? byId<HTMLDivElement>("pdf-preview")
    : cloneWithoutIds(templates.pdf);
  const binaryPreview = isFirst
    ? byId<HTMLDivElement>("binary-preview")
    : cloneWithoutIds(templates.binary);
  const planPreview = isFirst
    ? byId<HTMLDivElement>("plan-preview")
    : cloneWithoutIds(templates.plan);
  const emptyEditor = isFirst
    ? byId<HTMLDivElement>("empty-editor")
    : cloneWithoutIds(templates.empty);
  if (!isFirst) {
    groupTabs.replaceChildren();
    groupEditor.replaceChildren();
    pdfPreview.replaceChildren();
    planPreview.replaceChildren();
    imagePreview.classList.remove("zoomed");
  }
  groupTabs.classList.add("editor-group-tabs");
  groupEditor.classList.add("editor-group-monaco");
  imagePreview.classList.add("editor-group-image-preview");
  pdfPreview.classList.add("editor-group-pdf-preview");
  binaryPreview.classList.add("editor-group-binary-preview");
  planPreview.classList.add("editor-group-plan-preview");
  emptyEditor.classList.add("editor-group-empty");
  const binaryName = binaryPreview.querySelector("h2");
  if (!(binaryName instanceof HTMLElement)) {
    throw new Error("Binary preview template is missing its heading");
  }
  const image = imagePreview.querySelector("img");
  const imageMeta = imagePreview.querySelector("p");
  if (
    !(image instanceof HTMLImageElement) ||
    !(imageMeta instanceof HTMLElement)
  ) {
    throw new Error("Editor preview template is missing its image elements");
  }
  const toolbar = element("div", "editor-group-toolbar");
  const addAction = (label: string, title: string, action: () => void) => {
    const button = document.createElement("button");
    button.className = "editor-group-action";
    button.type = "button";
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.onclick = (event) => {
      event.stopPropagation();
      action();
    };
    toolbar.append(button);
  };
  addAction("↔", "Split Editor Right", () =>
    splitEditorGroup("horizontal", groupId),
  );
  addAction("↕", "Split Editor Down", () =>
    splitEditorGroup("vertical", groupId),
  );
  addAction("⇥", "Move Tab to Next Group", () =>
    moveActiveTabToNextGroup(groupId),
  );
  addAction("⇢", "Focus Next Group", () =>
    focusEditorGroupRelative(1, groupId),
  );
  addAction("⇠", "Focus Previous Group", () =>
    focusEditorGroupRelative(-1, groupId),
  );
  addAction(
    "×",
    "Close Editor Group",
    () => void closeEditorGroupById(groupId),
  );
  header.append(groupTabs, toolbar);
  content.append(
    groupEditor,
    imagePreview,
    pdfPreview,
    binaryPreview,
    planPreview,
    emptyEditor,
  );
  pane.append(header, content);

  const view: EditorGroupView = {
    pane,
    tabsEl: groupTabs,
    editorHost: groupEditor,
    imagePreview,
    image,
    imageMeta,
    pdfPreview,
    binaryPreview,
    binaryName,
    planPreview,
    emptyEditor,
  };
  view.editor = monaco.editor.create(groupEditor, editorOptions);
  view.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
    setActiveEditorGroup(groupId, false);
    void saveActive();
  });
  view.editor.addAction({
    id: "continue.editSelection." + groupId,
    label: "Edit Selection with AI",
    keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyI],
    contextMenuGroupId: "1_modification",
    run: () => {
      setActiveEditorGroup(groupId, false);
      editSelection();
    },
  });
  view.editor.onDidChangeModelContent(() => queueMicrotask(renderTabs));
  view.editor.onDidChangeCursorPosition(() => {
    if (
      groupId !== editorGroupsState.activeGroupId ||
      restoringNavigation ||
      reviewWiring.getReview() ||
      !activeTab
    )
      return;
    if (navigationTimer) clearTimeout(navigationTimer);
    navigationTimer = setTimeout(recordCurrentNavigation, 350);
  });
  view.editor.onDidFocusEditorWidget(() =>
    setActiveEditorGroup(groupId, false),
  );
  pane.addEventListener("focusin", () => setActiveEditorGroup(groupId, false));
  pane.addEventListener("pointerdown", () =>
    setActiveEditorGroup(groupId, false),
  );
  groupTabs.onkeydown = (event) => {
    const group = getEditorGroup(editorGroupsState, groupId);
    if (!group?.tabs.length) return;
    const focusedPath = (event.target as HTMLElement).closest<HTMLElement>(
      ".tab",
    )?.dataset.path;
    const index = Math.max(
      0,
      group.tabs.indexOf(focusedPath ?? group.activePath ?? ""),
    );
    const targets: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: group.tabs.length - 1,
    };
    if (event.key in targets) {
      event.preventDefault();
      const path =
        group.tabs[
          (targets[event.key] + group.tabs.length) % group.tabs.length
        ];
      const tab = groupTab(path);
      if (tab) activate(tab, groupId);
    } else if (event.key === "Delete") {
      event.preventDefault();
      const tab = groupTab(focusedPath ?? group.activePath);
      if (tab) void closeTab(tab, groupId);
    }
  };
  if (!isFirst) {
    image.removeAttribute("src");
    imageMeta.textContent = "";
    for (const button of emptyEditor.querySelectorAll<HTMLButtonElement>(
      "[data-command]",
    )) {
      button.onclick = () => runShortcut(button.dataset.command!);
    }
  }
  editorGroupViews.set(groupId, view);
  return view;
}

function syncEditorGroupLayout() {
  const groups = listEditorGroups(editorGroupsState);
  const live = new Set(groups.map((group) => group.id));
  for (const [id, view] of editorGroupViews) {
    if (live.has(id)) continue;
    view.pdfDispose?.();
    view.editor?.setModel(null);
    view.editor?.dispose();
    editorGroupViews.delete(id);
  }
  for (const group of groups) {
    if (!editorGroupViews.has(group.id)) createEditorGroupView(group.id);
  }
  const projectKeyForLayout = activeProjectId ?? "home";
  editorGroupLayout?.update(
    editorGroupsState,
    new Map([...editorGroupViews].map(([id, view]) => [id, view.pane])),
    projectKeyForLayout,
    (splitId, sizes) => {
      if ((activeProjectId ?? "home") !== projectKeyForLayout) return;
      if (sizes.length < 2) return;
      const total = sizes[0] + sizes[1];
      if (!Number.isFinite(total) || total <= 0) return;
      editorGroupsState = resizeEditorSplit(editorGroupsState, splitId, [
        sizes[0] / total,
        sizes[1] / total,
      ]);
    },
  );
  for (const [id, view] of editorGroupViews) {
    view.pane.classList.toggle(
      "active-group",
      id === editorGroupsState.activeGroupId,
    );
  }
}

function initializeEditorGroupWorkbench() {
  if (editorGroupLayout) return;
  editorGroupHost = byId<HTMLDivElement>("editor-groups");
  editorGroupHost.classList.add("editor-group-layout");
  byId("split-editor-wrap").remove();

  reviewTabsEl = element("div", "review-tabs");
  reviewTabsEl.id = "review-tabs";
  byId("editor-pane").insertBefore(reviewTabsEl, editorGroupHost);

  editorGroupTemplates = {
    tabs: cloneWithoutIds(tabsEl),
    editor: cloneWithoutIds(editorHost),
    image: cloneWithoutIds(byId<HTMLDivElement>("image-preview")),
    pdf: cloneWithoutIds(byId<HTMLDivElement>("pdf-preview")),
    binary: cloneWithoutIds(byId<HTMLDivElement>("binary-preview")),
    plan: cloneWithoutIds(byId<HTMLDivElement>("plan-preview")),
    empty: cloneWithoutIds(byId<HTMLDivElement>("empty-editor")),
  };
  createEditorGroupView("group-1");
  editorGroupLayout = mountEditorGroupLayout(editorGroupHost);
  syncEditorGroupLayout();
}

function focusGroupEditor(groupId: string) {
  const group = getEditorGroup(editorGroupsState, groupId);
  const tab = groupTab(group?.activePath);
  if (!tab || tab.imageDataUrl || tab.pdfData || tab.binary || tab.planPreview)
    return;
  editorGroupViews.get(groupId)?.editor?.focus();
}

function splitEditorGroup(
  orientation: "horizontal" | "vertical",
  groupId = editorGroupsState.activeGroupId,
) {
  if (!activeProjectId) return;
  saveGroupViewState(editorGroupsState.activeGroupId);
  editorGroupsState = activateEditorGroup(editorGroupsState, groupId);
  const next = splitActiveEditorGroup(editorGroupsState, orientation);
  if (next === editorGroupsState) {
    syncAllGroupViews();
    return;
  }
  editorGroupsState = next;
  const seeded = getEditorGroup(next, next.activeGroupId)?.activePath;
  if (activeProjectId && seeded) {
    editorGroupViewStates.set(
      activeProjectId,
      next.activeGroupId,
      seeded,
      editorGroupViewStates.get(activeProjectId, groupId, seeded),
    );
  }
  syncEditorGroupLayout();
  syncAllGroupViews();
  const seededTab = groupTab(seeded);
  if (seededTab) reportTab(seededTab, "opened");
  focusGroupEditor(editorGroupsState.activeGroupId);
}

function focusEditorGroupRelative(
  direction: 1 | -1,
  fromGroupId = editorGroupsState.activeGroupId,
) {
  if (fromGroupId !== editorGroupsState.activeGroupId)
    setActiveEditorGroup(fromGroupId);
  const next = focusNextEditorGroup(editorGroupsState, direction);
  if (next === editorGroupsState) {
    focusGroupEditor(editorGroupsState.activeGroupId);
    return;
  }
  saveGroupViewState(editorGroupsState.activeGroupId);
  editorGroupsState = next;
  const group = getEditorGroup(editorGroupsState, next.activeGroupId);
  const view = editorGroupViews.get(next.activeGroupId);
  activeTab = groupTab(group?.activePath);
  editor = view?.editor;
  renderTabs();
  if (activeTab) reportTab(activeTab, "opened");
  if (openPanel === "problems") diagnostics.renderProblems();
  focusGroupEditor(next.activeGroupId);
}

function moveActiveTabToNextGroup(
  sourceGroupId = editorGroupsState.activeGroupId,
) {
  if (sourceGroupId !== editorGroupsState.activeGroupId)
    setActiveEditorGroup(sourceGroupId);
  const source = getEditorGroup(editorGroupsState, sourceGroupId);
  const path = source?.activePath;
  if (!path) {
    noticeGentle("Open a file in this group before moving a tab.");
    return;
  }
  if (listEditorGroups(editorGroupsState).length < 2) {
    noticeGentle("Split the editor before moving a tab to another group.");
    return;
  }
  saveGroupViewState(sourceGroupId);
  const targetGroupId = focusNextEditorGroup(
    editorGroupsState,
    1,
  ).activeGroupId;
  if (activeProjectId) {
    editorGroupViewStates.set(
      activeProjectId,
      targetGroupId,
      path,
      editorGroupViewStates.get(activeProjectId, sourceGroupId, path),
    );
  }
  const tab = groupTab(path);
  if (!tab) return;
  editorGroupsState = moveEditorTab(
    editorGroupsState,
    sourceGroupId,
    targetGroupId,
    path,
  );
  syncGroupView(sourceGroupId);
  syncGroupView(targetGroupId);
  setActiveEditorGroup(targetGroupId);
  focusGroupEditor(targetGroupId);
  reportTab(tab, "opened");
  renderTabs();
}

async function closeEditorGroupById(groupId: string) {
  if (!activeProjectId) return;
  const group = getEditorGroup(editorGroupsState, groupId);
  if (!group) return;
  if (listEditorGroups(editorGroupsState).length <= 1) {
    noticeGentle("The last editor group cannot be closed.");
    return;
  }
  const finalMemberships = group.tabs
    .filter((path) => groupsContainingTab(editorGroupsState, path).length === 1)
    .map((path) => groupTab(path))
    .filter((tab): tab is Tab => Boolean(tab));
  const dirty = finalMemberships.filter(
    (tab) =>
      !tab.planPreview &&
      tab.model.getAlternativeVersionId() !== tab.savedVersion,
  );
  if (dirty.length) {
    const choice = await askGentle(
      "Close editor group",
      "Closing this group will discard unsaved changes in: " +
        dirty.map((tab) => tab.path).join(", ") +
        ". Continue?",
      [
        { id: "keep", label: "Keep group open" },
        { id: "close", label: "Close group", primary: true },
      ],
    );
    if (choice !== "close") return;
    const current = getEditorGroup(editorGroupsState, groupId);
    if (
      !current ||
      finalMemberships.some(
        (tab) =>
          groupsContainingTab(editorGroupsState, tab.path).length > 1 ||
          !current.tabs.includes(tab.path),
      )
    ) {
      return;
    }
  }
  const wasActive = groupId === editorGroupsState.activeGroupId;
  saveGroupViewState(groupId);
  const next = closeEditorGroup(editorGroupsState, groupId);
  if (next === editorGroupsState) return;
  editorGroupsState = next;
  if (activeProjectId)
    editorGroupViewStates.deleteGroup(activeProjectId, groupId);
  syncEditorGroupLayout();
  syncAllGroupViews();
  for (const tab of finalMemberships) {
    tabs = tabs.filter((candidate) => candidate !== tab);
    reportTab(tab, "closed");
    editorGroupViewStates.deleteFile(activeProjectId ?? "", tab.path);
    tab.model.dispose();
  }
  renderTabs();
  if (wasActive && activeTab) reportTab(activeTab, "opened");
  if (wasActive) focusGroupEditor(editorGroupsState.activeGroupId);
}

function showEditor() {
  const view = editorGroupViews.get(editorGroupsState.activeGroupId);
  if (!view?.editor) throw new Error("The active editor group is not mounted");
  editor = view.editor;
  return view.editor;
}

function renderTabs() {
  let focusedTabs: HTMLDivElement | undefined;
  for (const group of listEditorGroups(editorGroupsState)) {
    const view = editorGroupViews.get(group.id);
    if (!view) continue;
    view.pane.classList.toggle(
      "active-group",
      group.id === editorGroupsState.activeGroupId,
    );
    if (view.tabsEl.contains(document.activeElement)) focusedTabs = view.tabsEl;
    const fileTabs = group.tabs.flatMap((path) => {
      const tab = groupTab(path);
      if (!tab) return [];
      const dirty =
        !tab.planPreview &&
        tab.model.getAlternativeVersionId() !== tab.savedVersion;
      const selected = group.activePath === tab.path && !reviewWiring.getReview();
      const item = document.createElement("div");
      item.className =
        "tab" + (selected ? " active" : "") + (dirty ? " dirty" : "");
      item.title = tab.path;
      item.dataset.path = tab.path;
      item.setAttribute("role", "tab");
      item.setAttribute("aria-selected", String(selected));
      item.tabIndex = selected ? 0 : -1;
      const name = element("span", "name", tab.path.split("/").pop()!);
      const icon = element("span", "icon");
      icon.innerHTML = fileIcon(name.textContent ?? "");
      if (tab.savedVersion === null) {
        name.textContent = "Conflict: " + name.textContent;
        item.title =
          tab.path + " changed on disk. Saving will ask before overwriting.";
      }
      const close = element("button", "close", "×");
      close.type = "button";
      close.tabIndex = -1;
      close.setAttribute("aria-label", "Close " + name.textContent);
      close.onclick = (event) => {
        event.stopPropagation();
        void closeTab(tab, group.id);
      };
      item.append(icon, name, close);
      item.onclick = () => activate(tab, group.id);
      item.onauxclick = (event) => {
        if (event.button === 1) {
          event.preventDefault();
          void closeTab(tab, group.id);
        }
      };
      return [item];
    });
    view.tabsEl.replaceChildren(...fileTabs);
  }

  const pending = sessionReviews(reviewWiring.getQueue(), reviewWiring.getScope());
  const reviewTabEls = reviewWiring.getTabState().txIds.flatMap((txId, index) => {
    const state = pending.find((item) => reviewKey(item) === txId);
    if (!state) return [];
    const selected = reviewWiring.getReview()?.txId === txId;
    const path = toRelative(state.filepath ?? "");
    const item = document.createElement("div");
    item.className = "tab review-tab" + (selected ? " active" : "");
    item.title = path + " · transaction " + txId;
    item.setAttribute("role", "tab");
    item.setAttribute("aria-selected", String(selected));
    item.tabIndex = selected ? 0 : -1;
    const name = element(
      "span",
      "name",
      (path.split("/").pop() ?? path) + " · " + txId.slice(0, 6),
    );
    const close = element("button", "close", "×");
    close.type = "button";
    close.tabIndex = -1;
    close.setAttribute(
      "aria-label",
      "Close reviewWiring.getReview() " + path + " " + (index + 1),
    );
    close.onclick = (event) => {
      event.stopPropagation();
      reviewWiring.closeReviewTab(txId);
    };
    item.append(name, close);
    item.onclick = () => reviewWiring.openReviewTab(state);
    item.onauxclick = (event) => {
      if (event.button === 1) {
        event.preventDefault();
        reviewWiring.closeReviewTab(txId);
      }
    };
    return [item];
  });
  const closeAll = element("button", "review-close-all", "Close all");
  closeAll.type = "button";
  closeAll.tabIndex = -1;
  closeAll.setAttribute("aria-label", "Close all reviewWiring.getReview() tabs");
  closeAll.title = "Close all reviewWiring.getReview() tabs; pending edits stay open";
  closeAll.onclick = reviewWiring.closeAllReviewTabs;
  if (reviewTabsEl) {
    reviewTabsEl.onkeydown = (event) => {
      const items = [...reviewTabsEl.querySelectorAll<HTMLElement>(".tab")];
      const index = items.indexOf(
        (event.target as HTMLElement).closest(".tab") as HTMLElement,
      );
      if (index < 0) return;
      const targets: Record<string, number> = {
        ArrowLeft: index - 1,
        ArrowRight: index + 1,
        Home: 0,
        End: items.length - 1,
      };
      if (event.key in targets) {
        event.preventDefault();
        items[(targets[event.key] + items.length) % items.length]?.focus();
      } else if (event.key === "Delete") {
        event.preventDefault();
        const txId = reviewWiring.getTabState().txIds[index];
        if (txId) reviewWiring.closeReviewTab(txId);
      }
    };
  }
  reviewTabsEl?.replaceChildren(
    ...reviewTabEls,
    ...(reviewTabEls.length ? [closeAll] : []),
  );
  if (focusedTabs)
    focusedTabs.querySelector<HTMLElement>(".tab.active")?.focus();
  app.classList.toggle(
    "has-file",
    tabs.length > 0 || reviewWiring.getTabState().txIds.length > 0,
  );
  const selectedPath = reviewWiring.getReview()?.filepath
    ? toRelative(reviewWiring.getReview()!.filepath ?? "")
    : activeTab?.path;
  document
    .querySelectorAll(".node[data-path]")
    .forEach((node) =>
      node.classList.toggle(
        "active",
        (node as HTMLElement).dataset.path === selectedPath,
      ),
    );
}

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "svg",
  "avif",
  "ico",
]);
const BINARY_EXTENSIONS = new Set([
  "zip",
  "gz",
  "tar",
  "exe",
  "dll",
  "so",
  "dylib",
  "bin",
  "mp3",
  "mp4",
  "mov",
  "wav",
  "ogg",
  "woff",
  "woff2",
  "ttf",
  "otf",
]);
const extensionOf = (path: string) =>
  path.split(".").pop()?.toLowerCase() ?? "";

function showPreview(tab: Tab | undefined) {
  const view = editorGroupViews.get(editorGroupsState.activeGroupId);
  if (view) showGroupPreview(view, tab);
}

function reportTab(tab: Tab, change: "opened" | "closed") {
  if (activeProjectId) {
    desktop.tabChanged(activeProjectId, change, tab.model.uri.toString());
  }
}

function reportEdits(model: monaco.editor.ITextModel) {
  let before = model.getValue();
  model.onDidChangeContent(({ changes, isFlush }) => {
    const fileContentsBefore = before;
    before = model.getValue();
    const edit = changes.at(-1);
    if (!activeProjectId || !edit || isFlush) return;
    const { startLineNumber, startColumn, endLineNumber, endColumn } =
      edit.range;
    const start = { line: startLineNumber - 1, character: startColumn - 1 };
    const cursor = model.getPositionAt(edit.rangeOffset + edit.text.length);
    desktop.fileEdited(activeProjectId, {
      filepath: model.uri.toString(),
      range: {
        start,
        end: { line: endLineNumber - 1, character: endColumn - 1 },
      },
      fileContents: before,
      fileContentsBefore,
      editText: edit.text,
      beforeCursorPos: start,
      afterCursorPos: {
        line: cursor.lineNumber - 1,
        character: cursor.column - 1,
      },
      workspaceDir: monaco.Uri.file(workspacePath).toString(),
    });
  });
}

function activate(tab: Tab, groupId = editorGroupsState.activeGroupId) {
  if (!reviewWiring.getReview()) recordCurrentNavigation();
  saveGroupViewState(editorGroupsState.activeGroupId);
  editorGroupsState = addEditorTab(editorGroupsState, groupId, tab.path);
  activeTab = tab;
  const view = editorGroupViews.get(groupId);
  if (view?.editor) editor = view.editor;
  reportTab(tab, "opened");
  syncGroupView(groupId);
  if (reviewWiring.getReview()) {
    renderTabs();
    reviewWiring.hideReview();
    return;
  }
  renderTabs();
  if (openPanel === "problems") diagnostics.renderProblems();
  recordCurrentNavigation();
}

async function closeTab(tab: Tab, groupId = editorGroupsState.activeGroupId) {
  const group = getEditorGroup(editorGroupsState, groupId);
  if (!group?.tabs.includes(tab.path)) return;
  const remaining = groupsContainingTab(editorGroupsState, tab.path).filter(
    (id) => id !== groupId,
  );
  if (
    remaining.length === 0 &&
    !tab.planPreview &&
    tab.model.getAlternativeVersionId() !== tab.savedVersion
  ) {
    const choice = await askGentle(
      "Unsaved changes",
      tab.path + " has unsaved changes. Close it anyway? History is preserved.",
      [
        { id: "keep", label: "Keep open" },
        { id: "close", label: "Close anyway", primary: true },
      ],
    );
    if (choice !== "close") return;
    if (
      !getEditorGroup(editorGroupsState, groupId)?.tabs.includes(tab.path) ||
      groupsContainingTab(editorGroupsState, tab.path).length > 1
    ) {
      return;
    }
  }
  editorGroupsState = closeEditorTab(editorGroupsState, groupId, tab.path);
  if (activeProjectId) {
    editorGroupViewStates.set(activeProjectId, groupId, tab.path, undefined);
  }
  syncGroupView(groupId);
  if (remaining.length === 0) {
    tabs = tabs.filter((candidate) => candidate !== tab);
    reportTab(tab, "closed");
    editorGroupViewStates.deleteFile(activeProjectId ?? "", tab.path);
    tab.model.dispose();
  }
  if (groupId === editorGroupsState.activeGroupId) {
    const activeGroup = getEditorGroup(editorGroupsState, groupId);
    activeTab = groupTab(activeGroup?.activePath);
    editor = editorGroupViews.get(groupId)?.editor;
    if (!activeTab) editor?.setModel(null);
  }
  renderTabs();
  if (groupId === editorGroupsState.activeGroupId && activeTab) {
    reportTab(activeTab, "opened");
    const view = editorGroupViews.get(groupId);
    if (!view?.tabsEl.contains(document.activeElement)) {
      focusGroupEditor(groupId);
    }
  }
}

async function openFile(
  path: string,
  txId?: string,
  targetGroupId?: string,
): Promise<boolean> {
  const pending = txId ? reviewWiring.findPending(txId) : undefined;
  if (pending) {
    reviewWiring.openReviewTab(pending);
    desktop.sendToChat("desktop/focusSettings", "navigation");
    diffEditor?.focus();
    if (pending.kind === "create") return true;
  } else {
    if (txId) {
      reviewWiring.setPendingOpenTxId(txId);
      return false;
    }
    if (reviewWiring.getReview()) reviewWiring.hideReview();
  }
  const relative = toRelative(pending?.filepath ?? path);
  const projectId = activeProjectId;
  let groupId = targetGroupId ?? editorGroupsState.activeGroupId;
  let tab = groupTab(relative);
  if (tab?.planPreview && !pending) {
    let content: string;
    try {
      content = await desktop.read(relative);
    } catch (error) {
      noticeGentle(
        `Could not open PLAN.md: ${error instanceof Error ? error.message : "Could not read the managed plan."}`,
      );
      return false;
    }
    if (projectId !== activeProjectId) return false;
    if (content !== tab.model.getValue()) {
      tab.model.setValue(content);
      tab.savedVersion = tab.model.getAlternativeVersionId();
    }
    activate(tab, groupId);
    return true;
  }
  if (!tab) {
    const ext = extensionOf(relative);
    let imageDataUrl: string | undefined;
    let pdfData: Uint8Array | undefined;
    let content: string;
    const binary = !pending && BINARY_EXTENSIONS.has(ext);
    if (!pending && (IMAGE_EXTENSIONS.has(ext) || ext === "pdf")) {
      try {
        if (ext === "pdf") {
          pdfData = await desktop.readPdf(relative);
        } else {
          imageDataUrl = (await desktop.readImage(relative)).dataUrl;
        }
      } catch (error) {
        noticeGentle(
          error instanceof Error ? error.message : "Could not open file.",
        );
        return false;
      }
      content = "";
    } else if (binary) {
      content = "";
    } else if (pending?.originalFileContent !== undefined) {
      content = pending.originalFileContent;
    } else {
      try {
        content = await desktop.read(relative);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Could not read the file.";
        noticeGentle(
          isManagedPlanPath(relative)
            ? `Could not open PLAN.md: ${message}`
            : `Could not open ${relative}: ${message}`,
        );
        return false;
      }
    }
    if (projectId !== activeProjectId) return false;
    if (!getEditorGroup(editorGroupsState, groupId)) {
      groupId = editorGroupsState.activeGroupId;
    }
    tab = groupTab(relative);
    if (!tab) {
      const model = monaco.editor.createModel(
        content,
        imageDataUrl || pdfData || binary ? undefined : languageFor(relative),
        monaco.Uri.file(workspacePath + "/" + relative),
      );
      tab = {
        path: relative,
        model,
        savedVersion: model.getAlternativeVersionId(),
        imageDataUrl,
        pdfData,
        binary,
        planPreview: !pending && isManagedPlanPath(relative),
      };
      if (!tab.planPreview) reportEdits(model);
      tabs.push(tab);
    }
  }
  if (pending) {
    editorGroupsState = addEditorTab(editorGroupsState, groupId, tab.path);
    activeTab = tab;
    editor = editorGroupViews.get(groupId)?.editor;
    syncGroupView(groupId);
    renderTabs();
  } else {
    activate(tab, groupId);
  }
  return true;
}

async function openManagedPlan(path: string) {
  const managed = managedPlanRelativePath(path);
  const relative = managed ?? path;
  settingsPanel.closeOverlays();
  const opened = await openFile(relative);
  if (!opened) return;
  split?.ensureEditorVisible();
  if (!managed) {
    focusGroupEditor(editorGroupsState.activeGroupId);
    syncChatBounds();
    return;
  }
  if (!activeTab?.planPreview || activeTab.path !== relative) {
    noticeGentle(
      "Could not open PLAN.md: protected preview did not become active.",
    );
    return;
  }
  const view = editorGroupViews.get(editorGroupsState.activeGroupId);
  if (view) {
    view.planPreview.scrollTop = 0;
    view.planPreview.focus({ preventScroll: true });
  }
  syncChatBounds();
}

function insertText(text: string) {
  const selection =
    reviewWiring.getReview() ||
    activeTab?.imageDataUrl ||
    activeTab?.pdfData ||
    activeTab?.binary ||
    activeTab?.planPreview
      ? undefined
      : editor?.getSelection();
  if (
    !editor ||
    !selection ||
    !editor.executeEdits("chat", [
      { range: selection, text, forceMoveMarkers: true },
    ])
  ) {
    noticeGentle("Open a text file in the editor to insert code.");
    return;
  }
  editor.pushUndoStop();
  editor.focus();
}

function editSelection() {
  const selection = editor?.getSelection();
  if (!activeTab || !selection || activeTab.binary || activeTab.planPreview)
    return;
  const { model, savedVersion } = activeTab;
  if (model.getAlternativeVersionId() !== savedVersion) {
    noticeGentle("Save the file before editing it with AI.");
    return;
  }
  const { startLineNumber, endColumn } = selection;
  const endLineNumber =
    endColumn === 1 && selection.endLineNumber > startLineNumber
      ? selection.endLineNumber - 1
      : selection.endLineNumber;
  const range = new monaco.Range(
    startLineNumber,
    1,
    endLineNumber,
    model.getLineMaxColumn(endLineNumber),
  );
  chatCommand("setCodeToEdit", {
    filepath: model.uri.toString(),
    range: {
      start: { line: startLineNumber - 1, character: 0 },
      end: { line: endLineNumber - 1, character: range.endColumn - 1 },
    },
    contents: model.getValueInRange(range),
  });
  desktop.sendToChat("desktop/focusSettings", "content");
  desktop.sendToChat("focusEdit", undefined);
}

async function saveActive() {
  if (!activeTab || reviewWiring.getReview()) {
    return;
  }
  await saveTab(activeTab, desktop, confirm);
  renderTabs();
}

function pruneProjectTabs(state: ProjectState) {
  const live = new Set(state.projects.map((p) => p.id));
  for (const [id, saved] of projectTabs) {
    if (live.has(id)) continue;
    saved.tabs.forEach((tab) => tab.model.dispose());
    editorGroupViewStates.deleteProject(id);
    reviewWiring.pruneProject(id);
    projectTabs.delete(id);
    navigationHistories.delete(id);
  }
}

async function switchProject(state: ProjectState) {
  if (state.activeId !== activeProjectId) {
    if (navigationTimer) clearTimeout(navigationTimer);
    recordCurrentNavigation();
    reviewWiring.saveViewState();
    for (const group of listEditorGroups(editorGroupsState)) {
      saveGroupViewState(group.id);
    }
    if (!settingsPanel.isSettingsHidden()) settingsPanel.setOverlay(undefined, true);
    if (activeProjectId) {
      reviewWiring.rememberTabs();
      projectTabs.set(activeProjectId, {
        tabs,
        activeTab,
        groups: editorGroupsState,
      });
    }
    for (const view of editorGroupViews.values()) {
      view.editor?.setModel(null);
      view.currentPath = undefined;
    }
  }
  if (state.activeId === activeProjectId) {
    pruneProjectTabs(state);
    reviewWiring.syncReviews(state.reviewState);
    syncPlanPanel(state.planState);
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
  syncPlanPanel(state.planState);
  const restored = activeProjectId
    ? projectTabs.get(activeProjectId)
    : undefined;
  tabs = restored?.tabs ?? [];
  editorGroupsState = restored?.groups ?? createEditorGroupsState();
  activeTab = groupTab(
    getEditorGroup(editorGroupsState, editorGroupsState.activeGroupId)
      ?.activePath,
  );
  gitWiring.closeGitDiff();
  diagnostics.updateProblemsBadge();
  pruneProjectTabs(state);
  app.classList.toggle("home", !activeProjectId);
  syncEditorGroupLayout();
  syncAllGroupViews();
  reviewWiring.renderReview();
  if (!activeProjectId) {
    if (openPanel === "terminal") showPanel(null);
    workspacePath = "";
    document.title = "Continue";
    tree.replaceChildren();
    desktop.watchDirs([]);
    await Promise.all([workspace.renderRecent(), settingsPanel.refreshWelcomeModels()]);
    return;
  }
  const info = await desktop.info();
  if (state.activeId !== activeProjectId) return;
  workspacePath = info.path;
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
  return tabs.flatMap((tab) =>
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
    void refreshManagedPlans(true);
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

let planPanelState: PlanPanelState | undefined;
let lastPlanMarkdownPath: string | undefined;
let managedPlanPaths: string[] = [];
let managedPlansProjectId: string | null | undefined;
let managedPlansLoading = false;

async function closeDeletedPlanTab(path: string) {
  const relative = managedPlanRelativePath(path);
  if (!relative) return;
  const tab = explorer.openTabForPath(relative);
  if (!tab?.planPreview) return;
  try {
    await desktop.read(relative);
  } catch {
    await explorer.closeTabEverywhere(tab);
  }
}

async function refreshManagedPlans(force = false) {
  const projectId = activeProjectId;
  if (!projectId) {
    managedPlanPaths = [];
    managedPlansProjectId = null;
    return;
  }
  if (managedPlansLoading) return;
  if (!force && managedPlansProjectId === projectId) return;
  managedPlansLoading = true;
  try {
    const entries = await desktop.list(".continue/plans");
    const candidates = entries
      .filter(
        (entry) =>
          entry.isDir &&
          !entry.name.includes("/") &&
          !entry.name.includes("\\"),
      )
      .map((entry) => `.continue/plans/${entry.name}/PLAN.md`)
      .filter(isManagedPlanPath);
    const existing = await Promise.all(
      candidates.map(async (candidate) => {
        const dir = candidate.slice(0, -"/PLAN.md".length);
        const files = await desktop.list(dir).catch(() => []);
        return files.some((entry) => !entry.isDir && entry.name === "PLAN.md")
          ? candidate
          : undefined;
      }),
    );
    if (projectId !== activeProjectId) return;
    managedPlanPaths = existing
      .filter((path): path is string => Boolean(path))
      .sort();
    managedPlansProjectId = projectId;
  } catch {
    if (projectId !== activeProjectId) return;
    managedPlanPaths = [];
    managedPlansProjectId = projectId;
  } finally {
    managedPlansLoading = false;
    if (projectId === activeProjectId) {
      wirePlanPanelBody(byId("plan-execution-panel-body"), planPanelState);
    }
  }
}

function syncPlanPanel(state: PlanPanelState | undefined) {
  const previousPath = lastPlanMarkdownPath;
  planPanelState = state;
  lastPlanMarkdownPath = state?.markdownPath;
  wirePlanPanelBody(byId("plan-execution-panel-body"), state);
  if (previousPath !== lastPlanMarkdownPath) {
    if (previousPath) void closeDeletedPlanTab(previousPath);
    void refreshManagedPlans(true);
  } else {
    void refreshManagedPlans();
  }
}

function wirePlanPanelBody(
  body: HTMLElement,
  state: PlanPanelState | undefined,
) {
  const managedPlans =
    managedPlansProjectId === activeProjectId ? managedPlanPaths : [];
  body.innerHTML = renderPlanPanel(state, managedPlans);
  for (const open of body.querySelectorAll<HTMLButtonElement>(
    "[data-plan-open]",
  )) {
    open.onclick = () => void openManagedPlan(open.dataset.planOpen ?? "");
  }
  for (const remove of body.querySelectorAll<HTMLButtonElement>(
    "[data-plan-delete]",
  )) {
    remove.onclick = () =>
      void explorer.deleteManagedPlan(remove.dataset.planDelete ?? "");
  }
  const start = body.querySelector<HTMLButtonElement>("[data-plan-start]");
  if (start && state) {
    start.onclick = () =>
      desktop.sendToChat("desktop/planAction", {
        sessionId: state.sessionId,
        action: "start",
      });
  }
  for (const accept of body.querySelectorAll<HTMLButtonElement>(
    "[data-plan-accept]",
  )) {
    accept.onclick = () => {
      if (!state) return;
      desktop.sendToChat("desktop/planAction", {
        sessionId: state.sessionId,
        action: "acceptReview",
        taskId: accept.dataset.planAccept,
        snapshot: accept.dataset.planSnapshot || undefined,
      });
    };
  }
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
            run: () => navigateHistory("back"),
          },
          {
            label: "Forward",
            hint: "Alt Right",
            run: () => navigateHistory("forward"),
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
            run: () => splitEditorGroup("horizontal"),
          },
          {
            label: "Split Editor Down",
            run: () => splitEditorGroup("vertical"),
          },
          {
            label: "Move Tab to Next Group",
            run: () => moveActiveTabToNextGroup(),
          },
          {
            label: "Focus Next Group",
            run: () => focusEditorGroupRelative(1),
          },
          {
            label: "Focus Previous Group",
            run: () => focusEditorGroupRelative(-1),
          },
          {
            label: "Close Editor Group",
            run: () =>
              void closeEditorGroupById(editorGroupsState.activeGroupId),
          },
          {
            label: "Quick Open",
            hint: "Ctrl P",
            run: palette.openQuickOpen,
          },
          {
            label: "Find",
            hint: "Ctrl F",
            run: () => void editor?.getAction("actions.find")?.run(),
          },
          {
            label: "Replace",
            hint: "Ctrl H",
            run: () =>
              void editor
                ?.getAction("editor.action.startFindReplaceAction")
                ?.run(),
          },
          {
            label: "Go to Line",
            hint: "Ctrl G",
            run: () => void editor?.getAction("editor.action.gotoLine")?.run(),
          },
          {
            label: "Go to Symbol in File",
            hint: "Ctrl Shift O",
            run: () =>
              void editor?.getAction("editor.action.quickOutline")?.run(),
          },
          {
            label: "Go to Definition",
            hint: "F12",
            run: () =>
              void editor?.getAction("editor.action.revealDefinition")?.run(),
          },
          {
            label: "Peek Definition",
            hint: "Alt F12",
            run: () =>
              void editor?.getAction("editor.action.peekDefinition")?.run(),
          },
          {
            label: "Find References",
            hint: "Shift F12",
            run: () =>
              void editor?.getAction("editor.action.goToReferences")?.run(),
          },
          {
            label: "Rename Symbol",
            hint: "F2",
            run: () => void editor?.getAction("editor.action.rename")?.run(),
          },
          {
            label: "Code Actions",
            hint: "Ctrl .",
            run: () => void editor?.getAction("editor.action.quickFix")?.run(),
          },
          {
            label: "Format Document",
            hint: "Shift Alt F",
            run: () =>
              void editor?.getAction("editor.action.formatDocument")?.run(),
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
    editorGroupViews.get(editorGroupsState.activeGroupId)?.tabsEl ?? tabsEl;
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
          ? activeTab && editor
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
      if (activeTab) {
        void closeTab(activeTab);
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
  initializeEditorGroupWorkbench();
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
      splitEditorGroup("horizontal");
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
      navigateHistory(event.key === "ArrowLeft" ? "back" : "forward");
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

  desktop.onOpenFile(({ filepath, txId }) => void openFile(filepath, txId));
  setInterval(() => {
    const tab = activeTab;
    if (!tab?.planPreview || reviewWiring.getReview()) return;
    const projectId = activeProjectId;
    void desktop
      .read(tab.path)
      .then((content) => {
        if (
          projectId !== activeProjectId ||
          activeTab !== tab ||
          content === tab.model.getValue()
        ) {
          return;
        }
        tab.model.setValue(content);
        tab.savedVersion = tab.model.getAlternativeVersionId();
        showPreview(tab);
        renderTabs();
      })
      .catch(() => undefined);
  }, 1000);
  desktop.onInsertText(insertText);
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
    syncPlanPanel(state);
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
