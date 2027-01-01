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
import {
  changeAt,
  closeAllReviewTabs as closeAllReviewTabState,
  closeReviewTab as closeReviewTabState,
  hideReview as hideReviewTabState,
  openReviewTab as openReviewTabState,
  ReviewModelStore,
  type ReviewTabState,
  reconcileReview,
  rejectChange,
  removeReview,
  reviewKey,
  saveTab,
  selectReview,
  sessionReviews,
  type Tab,
  visibleReview,
} from "./review";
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
const byId = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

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
const settings = byId("settings");
const settingsMain = byId("settings-main");
const settingsButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>("#settings-nav button"),
);
const panelTabs = Array.from(
  document.querySelectorAll<HTMLButtonElement>("[data-panel]"),
);
let settingsChannel: BroadcastChannel | undefined;
let mcpNoticeChannel: BroadcastChannel | undefined;
let settingsOpener: HTMLElement | null = null;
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
    review ||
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
let reviewQueue: ApplyState[] = [];
let reviewScope: ReviewState | undefined;
let pendingOpenTxId: string | undefined;
let review: ApplyState | undefined;
let reviewChanges: monaco.editor.ILineChange[] | undefined;
let reviewTabState: ReviewTabState = { txIds: [] };
const reviewTabsByScope = new Map<string, ReviewTabState>();
const reviewUndo = new Map<string, string[]>();
const reviewAccepted = new Map<string, Set<number>>();

function reviewTabScopeKey(
  projectId: string | null = activeProjectId,
  scope: ReviewState | undefined = reviewScope,
) {
  return projectId && scope?.sessionId
    ? `${projectId}::${scope.sessionId}`
    : undefined;
}

function rememberReviewTabs() {
  const key = reviewTabScopeKey();
  if (key) reviewTabsByScope.set(key, reviewTabState);
}

function restoreReviewTabs(
  projectId: string | null,
  scope: ReviewState | undefined,
): ReviewTabState {
  const key = reviewTabScopeKey(projectId, scope);
  return key ? (reviewTabsByScope.get(key) ?? { txIds: [] }) : { txIds: [] };
}
let editor: monaco.editor.IStandaloneCodeEditor | undefined;
let editorGroupsState: EditorGroupsState = createEditorGroupsState();
let diffEditor: monaco.editor.IStandaloneDiffEditor | undefined;
type DiffViewState = ReturnType<
  monaco.editor.IStandaloneDiffEditor["saveViewState"]
>;
const reviewModels = new ReviewModelStore<
  monaco.editor.ITextModel,
  DiffViewState
>();
let activeReviewModelKey: string | undefined;

function reviewModelKey(txId: string) {
  return [
    activeProjectId ?? "home",
    reviewScope?.sessionId ?? "unknown",
    txId,
  ].join("::");
}

function saveReviewViewState() {
  if (!review || !diffEditor || !activeReviewModelKey) return;
  const models = reviewModels.get(activeReviewModelKey);
  if (models) models.viewState = diffEditor.saveViewState() ?? undefined;
}

function disposeReviewModelKey(key: string) {
  const models = reviewModels.get(key);
  if (!models) return;
  const active = diffEditor?.getModel();
  if (
    active?.original === models.original ||
    active?.modified === models.modified
  ) {
    diffEditor?.setModel(null);
    activeReviewModelKey = undefined;
  }
  reviewModels.dispose(key);
}

function disposeReviewModels(txId: string) {
  disposeReviewModelKey(reviewModelKey(txId));
}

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
  const slot = settingsMain.dataset.tab ? settingsMain : chatSlot;
  const rect = slot.getBoundingClientRect();
  if (!byId("palette").hidden) renderPalette();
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
  if (openPanel === "problems") renderProblems();
}

function showGroupPreview(view: EditorGroupView, tab: Tab | undefined) {
  const showImage = Boolean(tab?.imageDataUrl) && !review;
  const pdf = !review && tab?.pdfData ? tab : undefined;
  if (view.pdfTab !== pdf) {
    view.pdfDispose?.();
    view.pdfTab = pdf;
    view.pdfDispose = pdf
      ? renderPdf(view.pdfPreview, pdf.pdfData!, pdf.path)
      : undefined;
  }
  view.imagePreview.hidden = !showImage;
  view.pdfPreview.hidden = !pdf;
  const binary = !review && tab?.binary ? tab : undefined;
  view.binaryPreview.hidden = !binary;
  if (binary) view.binaryName.textContent = binary.path;
  const plan = !review && tab?.planPreview ? tab : undefined;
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
    const active = isActivePlanPath(plan.path);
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
        void deleteManagedPlan(deleteButton.dataset.planDelete ?? plan.path);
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
      review ||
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
  if (openPanel === "problems") renderProblems();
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
      const selected = group.activePath === tab.path && !review;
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

  const pending = sessionReviews(reviewQueue, reviewScope);
  const reviewTabEls = reviewTabState.txIds.flatMap((txId, index) => {
    const state = pending.find((item) => reviewKey(item) === txId);
    if (!state) return [];
    const selected = review?.txId === txId;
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
      "Close review " + path + " " + (index + 1),
    );
    close.onclick = (event) => {
      event.stopPropagation();
      closeReviewTab(txId);
    };
    item.append(name, close);
    item.onclick = () => openReviewTab(state);
    item.onauxclick = (event) => {
      if (event.button === 1) {
        event.preventDefault();
        closeReviewTab(txId);
      }
    };
    return [item];
  });
  const closeAll = element("button", "review-close-all", "Close all");
  closeAll.type = "button";
  closeAll.tabIndex = -1;
  closeAll.setAttribute("aria-label", "Close all review tabs");
  closeAll.title = "Close all review tabs; pending edits stay open";
  closeAll.onclick = closeAllReviewTabs;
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
        const txId = reviewTabState.txIds[index];
        if (txId) closeReviewTab(txId);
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
    tabs.length > 0 || reviewTabState.txIds.length > 0,
  );
  const selectedPath = review?.filepath
    ? toRelative(review.filepath)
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
  if (!review) recordCurrentNavigation();
  saveGroupViewState(editorGroupsState.activeGroupId);
  editorGroupsState = addEditorTab(editorGroupsState, groupId, tab.path);
  activeTab = tab;
  const view = editorGroupViews.get(groupId);
  if (view?.editor) editor = view.editor;
  reportTab(tab, "opened");
  syncGroupView(groupId);
  if (review) {
    renderTabs();
    hideReview();
    return;
  }
  renderTabs();
  if (openPanel === "problems") renderProblems();
  recordCurrentNavigation();
}

type GentleChoice = {
  id: string;
  label: string;
  primary?: boolean;
  disabled?: boolean;
};

/** Small elegant in-app card. Never a native modal, never steals focus. */
function askGentle(
  title: string,
  message: string,
  choices: GentleChoice[],
): Promise<string> {
  return new Promise((resolve) => {
    document.querySelector(".gentle-card")?.remove();
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : undefined;
    const card = element("div", "gentle-card");
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-label", title);
    const head = element("div", "gentle-card-head");
    const icon = element("span", "gentle-card-icon", "!");
    const text = element("div", "gentle-card-text");
    text.append(
      element("div", "gentle-card-title", title),
      element("div", "gentle-card-message", message),
    );
    const dismiss = element("button", "gentle-card-dismiss", "\u00d7");
    dismiss.setAttribute("aria-label", "Dismiss");
    head.append(icon, text, dismiss);
    const actions = element("div", "gentle-card-actions");
    const settle = (id: string) => {
      card.remove();
      if (previousFocus?.isConnected) previousFocus.focus();
      resolve(id);
    };
    dismiss.onclick = () => settle("dismiss");
    for (const choice of choices) {
      const button = element(
        "button",
        choice.primary ? "button primary small" : "button secondary small",
        choice.label,
      );
      button.disabled = choice.disabled === true;
      button.setAttribute("aria-disabled", String(button.disabled));
      button.onclick = () => settle(choice.id);
      actions.append(button);
    }
    card.append(head, actions);
    document.body.append(card);
    actions
      .querySelector<HTMLButtonElement>("button:not(:disabled)")
      ?.focus();
    card.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        settle("dismiss");
      }
    });
  });
}

function askGentleInput(
  title: string,
  initial: string,
): Promise<string | null> {
  return new Promise((resolve) => {
    document.querySelector(".gentle-card")?.remove();
    const card = element("div", "gentle-card");
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-label", title);
    const head = element("div", "gentle-card-head");
    const text = element("div", "gentle-card-text");
    text.append(element("div", "gentle-card-title", title));
    const dismiss = element("button", "gentle-card-dismiss", "\u00d7");
    dismiss.setAttribute("aria-label", "Dismiss");
    head.append(text, dismiss);
    const input = element("input", "gentle-card-input");
    input.id = "gentle-card-input";
    input.name = "gentle-card-input";
    input.autocomplete = "off";
    input.setAttribute("aria-label", title);
    input.value = initial;
    const actions = element("div", "gentle-card-actions");
    const settle = (value: string | null) => {
      card.remove();
      resolve(value);
    };
    dismiss.onclick = () => settle(null);
    const cancel = element("button", "button secondary small", "Cancel");
    cancel.onclick = () => settle(null);
    const ok = element("button", "button primary small", "OK");
    ok.onclick = () => settle(input.value);
    input.onkeydown = (event) => {
      if (event.key === "Enter") settle(input.value);
      else if (event.key === "Escape") settle(null);
    };
    actions.append(cancel, ok);
    card.append(head, input, actions);
    document.body.append(card);
    input.focus();
    input.select();
  });
}

function noticeGentle(message: string) {
  void askGentle("Continue", message, [
    { id: "ok", label: "OK", primary: true },
  ]);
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
  const pending = txId
    ? (selectReview(sessionReviews(reviewQueue, reviewScope), txId) ??
      reviewQueue.find(
        (item) =>
          item.txId === txId && item.sessionId === reviewScope?.sessionId,
      ))
    : undefined;
  if (pending) {
    openReviewTab(pending);
    desktop.sendToChat("desktop/focusSettings", "navigation");
    diffEditor?.focus();
    if (pending.kind === "create") return true;
  } else {
    if (txId) {
      pendingOpenTxId = txId;
      return false;
    }
    if (review) hideReview();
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
  closeOverlays();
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
    review ||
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
  if (!activeTab || review) {
    return;
  }
  await saveTab(activeTab, desktop, confirm);
  renderTabs();
}

function renderStats(changes: monaco.editor.ILineChange[]) {
  const count = (start: number, end: number) => (end > 0 ? end - start + 1 : 0);
  const added = changes.reduce(
    (sum, c) => sum + count(c.modifiedStartLineNumber, c.modifiedEndLineNumber),
    0,
  );
  const removed = changes.reduce(
    (sum, c) => sum + count(c.originalStartLineNumber, c.originalEndLineNumber),
    0,
  );
  byId("review-stats").innerHTML =
    `<span class="added">+${added}</span><span class="removed">-${removed}</span>`;
}

function renderChanges() {
  if (!diffEditor || !review) return;
  const changes = reviewChanges ?? [];
  if (reviewChanges) {
    const line = diffEditor.getModifiedEditor().getPosition()?.lineNumber ?? 1;
    byId("review-change").textContent = changes.length
      ? `Change ${changeAt(changes, line) + 1} of ${changes.length}`
      : "No changes left";
    renderStats(changes);
  }
  for (const id of ["previous-change", "next-change", "reject-change", "accept-change"]) {
    byId<HTMLButtonElement>(id).disabled = reviewChanges?.length === 0;
  }
  byId<HTMLButtonElement>("undo-change").disabled = !reviewUndo.get(
    reviewKey(review),
  )?.length;
}

function goToChange(step: number) {
  if (!diffEditor || !reviewChanges?.length) return;
  const view = diffEditor.getModifiedEditor();
  const count = reviewChanges.length;
  const index = changeAt(reviewChanges, view.getPosition()?.lineNumber ?? 1);
  const { modifiedStartLineNumber } =
    reviewChanges[(index + step + count) % count];
  const lineNumber = Math.max(1, modifiedStartLineNumber);
  view.setPosition({ lineNumber, column: 1 });
  view.revealLineInCenter(lineNumber);
}

function sendReviewedContent(content: string) {
  if (!review?.txId || !reviewScope || !activeProjectId) return;
  reviewChanges = undefined;
  desktop.reviewDiff({
    sessionId: reviewScope.sessionId,
    txId: review.txId,
    workspaceId: activeProjectId,
    content,
  });
}

function rejectCurrentChange() {
  if (!diffEditor || !review || !reviewChanges?.length) return;
  const line = diffEditor.getModifiedEditor().getPosition()?.lineNumber ?? 1;
  const current = review.fileContent ?? "";
  const key = reviewKey(review);
  reviewUndo.set(key, [...(reviewUndo.get(key) ?? []), current]);
  sendReviewedContent(
    rejectChange(
      review.originalFileContent ?? "",
      current,
      reviewChanges[changeAt(reviewChanges, line)],
    ),
  );
}

function acceptCurrentChange() {
  if (!diffEditor || !review || !reviewChanges?.length) return;
  const line = diffEditor.getModifiedEditor().getPosition()?.lineNumber ?? 1;
  const index = changeAt(reviewChanges, line);
  const key = reviewKey(review);
  const accepted = reviewAccepted.get(key) ?? new Set<number>();
  accepted.add(index);
  reviewAccepted.set(key, accepted);
  if (accepted.size >= reviewChanges.length) {
    reviewAccepted.delete(key);
    if (review.txId && reviewScope?.txIds.includes(review.txId) && activeProjectId) {
      desktop.settleDiff(true, {
        sessionId: reviewScope.sessionId,
        txId: review.txId,
        workspaceId: activeProjectId,
      });
    }
    return;
  }
  goToChange(1);
  renderChanges();
}

function undoRejectedChange() {
  if (!review || !reviewChanges) return;
  const content = reviewUndo.get(reviewKey(review))?.pop();
  if (content !== undefined) sendReviewedContent(content);
}

function renderReviewTitle(state: ApplyState, path: string) {
  byId("review-file").title = path;
  const pending = sessionReviews(reviewQueue, reviewScope);
  const pendingFiles = new Set(pending.map((item) => item.filepath)).size;
  const pendingLabel =
    pending.length > 1
      ? ` (${pending.length} edits, ${pendingFiles} ${pendingFiles === 1 ? "file" : "files"})`
      : "";
  byId("review-file").textContent =
    path + (state.kind === "create" ? " (new file)" : "") + pendingLabel;
  const list = byId<HTMLSelectElement>("review-file-list");
  list.replaceChildren(
    ...pending.map((item) => {
      const option = document.createElement("option");
      option.value = reviewKey(item);
      option.textContent = toRelative(item.filepath ?? "");
      option.selected = reviewKey(item) === reviewKey(state);
      return option;
    }),
  );
  list.onchange = () => {
    const next = pending.find((item) => reviewKey(item) === list.value);
    if (next) openReviewTab(next);
  };
}

function renderReview(selected?: ApplyState) {
  const previous = review;
  const focused =
    editorGroupHost.contains(document.activeElement) ||
    diffHost.contains(document.activeElement) ||
    reviewBar.contains(document.activeElement);
  if (
    previous &&
    (previous.txId !== selected?.txId ||
      previous.sessionId !== selected?.sessionId)
  ) {
    saveReviewViewState();
  }
  if (selected) saveGroupViewState(editorGroupsState.activeGroupId);
  review = selected;

  if (!review) {
    activeReviewModelKey = undefined;
    diffHost.hidden = true;
    reviewBar.hidden = true;
    editorGroupHost.hidden = false;
    syncAllGroupViews();
    if (focused) editor?.focus();
    renderTabs();
    return;
  }

  const state = review;
  const txId = reviewKey(state);
  const modelKey = reviewModelKey(txId);
  activeReviewModelKey = modelKey;
  const path = toRelative(state.filepath ?? "");
  renderReviewTitle(state, path);
  editorGroupHost.hidden = true;
  diffHost.hidden = false;

  if (!diffEditor) {
    diffEditor = monaco.editor.createDiffEditor(diffHost, {
      ...editorOptions,
      readOnly: true,
      ignoreTrimWhitespace: false,
      renderSideBySide: diffHost.clientWidth > 900,
    });
    diffEditor.onDidUpdateDiff(() => {
      if (!review || !diffEditor) return;
      reviewChanges = diffEditor.getLineChanges() ?? undefined;
      renderChanges();
    });
    diffEditor.getModifiedEditor().onDidChangeCursorPosition(renderChanges);
  }

  let models = reviewModels.get(modelKey);
  if (!models) {
    const language = languageFor(path);
    models = {
      original: monaco.editor.createModel(
        state.originalFileContent ?? "",
        language,
      ),
      modified: monaco.editor.createModel(state.fileContent ?? "", language),
    };
    reviewModels.set(modelKey, models);
  } else {
    const viewState = diffEditor.saveViewState();
    const position = diffEditor.getModifiedEditor().getPosition();
    if (models.original.getValue() !== (state.originalFileContent ?? "")) {
      models.original.setValue(state.originalFileContent ?? "");
    }
    if (models.modified.getValue() !== (state.fileContent ?? "")) {
      models.modified.setValue(state.fileContent ?? "");
    }
    diffEditor.restoreViewState(viewState);
    if (position) diffEditor.getModifiedEditor().setPosition(position);
  }

  const current = diffEditor.getModel();
  if (
    !current ||
    current.original !== models.original ||
    current.modified !== models.modified
  ) {
    diffEditor.setModel({
      original: models.original,
      modified: models.modified,
    });
    diffEditor.restoreViewState(models.viewState ?? null);
  }
  byId("review-stats").replaceChildren();
  byId("review-change").textContent = "";
  reviewChanges = diffEditor.getLineChanges() ?? undefined;
  renderChanges();
  if (focused) diffEditor.focus();
  reviewBar.hidden = false;
  diffEditor.layout();
  renderTabs();
}

function openReviewTab(state: ApplyState) {
  const txId = reviewKey(state);
  reviewTabState = openReviewTabState(reviewTabState, txId);
  rememberReviewTabs();
  renderReview(state);
}

function hideReview() {
  if (!review) return;
  reviewTabState = hideReviewTabState(reviewTabState);
  rememberReviewTabs();
  renderReview();
}

function closeReviewTab(txId: string) {
  const wasActive = review?.txId === txId;
  reviewTabState = closeReviewTabState(reviewTabState, txId);
  rememberReviewTabs();
  disposeReviewModels(txId);
  if (wasActive) renderReview();
  else renderTabs();
}

function closeAllReviewTabs() {
  const closed = [...reviewTabState.txIds];
  reviewTabState = closeAllReviewTabState();
  rememberReviewTabs();
  closed.forEach(disposeReviewModels);
  if (review) renderReview();
  else renderTabs();
}

function syncReviews(scope?: ReviewState) {
  if (reviewScope?.sessionId !== scope?.sessionId) {
    saveReviewViewState();
    rememberReviewTabs();
    reviewScope = scope;
    reviewTabState = restoreReviewTabs(activeProjectId, scope);
    renderReview();
    return;
  }
  const next = visibleReview(reviewQueue, reviewScope, scope, review);
  reviewScope = scope;
  if (review) renderReview(next);
  else renderTabs();
}

function showReview(state: ApplyState) {
  // Replay (restore/activate) re-emits pending states; dedupe by tx.
  const key = reviewKey(state);
  const existing = reviewQueue.findIndex((s) => reviewKey(s) === key);
  if (existing >= 0) reviewQueue[existing] = state;
  else reviewQueue.push(state);

  if (pendingOpenTxId === key) {
    pendingOpenTxId = undefined;
    openReviewTab(state);
    return;
  }
  // Restore only an explicit selection; new proposals never steal focus.
  if (review?.txId === key || reviewTabState.activeTxId === key) {
    renderReview(state);
  } else {
    renderTabs();
  }
}

function closeReview(state: ApplyState) {
  const txId = reviewKey(state);
  disposeReviewModels(txId);
  reviewUndo.delete(txId);
  reviewTabState = closeReviewTabState(reviewTabState, txId);
  for (const [key, state] of reviewTabsByScope) {
    reviewTabsByScope.set(key, closeReviewTabState(state, txId));
  }
  rememberReviewTabs();
  const remaining = removeReview(reviewQueue, state, review);
  const path = toRelative(state.filepath ?? "");
  const open = tabs.find((tab) => tab.path === path);
  if (open) reconcileReview(open, state);
  if (review) renderReview(remaining?.visible);
  else renderTabs();
}

const chevronIcon =
  '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M6 4l4 4-4 4" /></svg>';

const openDirs = new Set<string>();
let selectedExplorerDirectory = ".";

function watchOpenDirs() {
  desktop.watchDirs([
    ".",
    ...[...openDirs].filter((dir) =>
      dir
        .split("/")
        .slice(0, -1)
        .every((_, index, parts) =>
          openDirs.has(parts.slice(0, index + 1).join("/")),
        ),
    ),
  ]);
}

function openTabForPath(path: string) {
  return tabs.find((tab) => tab.path === path);
}

async function closeTabEverywhere(tab: Tab) {
  for (const groupId of groupsContainingTab(editorGroupsState, tab.path)) {
    await closeTab(tab, groupId);
  }
}

async function renameExplorerFile(path: string) {
  const name = await askGentleInput(
    "Rename file",
    path.split("/").pop() ?? path,
  );
  if (name === null) return;
  const nextName = name.trim();
  if (!isSingleFileName(nextName)) {
    noticeGentle("Enter a valid file name without path separators.");
    return;
  }
  const nextPath = explorerChildPath(explorerParentDirectory(path), nextName);
  if (nextPath === path) return;

  const tab = openTabForPath(path);
  if (tab && tab.model.getAlternativeVersionId() !== tab.savedVersion) {
    noticeGentle("Save or close the modified tab before renaming this file.");
    return;
  }

  try {
    await desktop.renameFile(path, nextPath);
    if (tab) await closeTabEverywhere(tab);
    await openFile(nextPath);
    await renderDir(".", tree, 0);
    void refreshGit();
    watchOpenDirs();
  } catch (error) {
    noticeGentle(
      error instanceof Error ? error.message : "Could not rename file.",
    );
  }
}

function isActivePlanPath(path: string): boolean {
  const activePath = planPanelState?.markdownPath?.replaceAll("\\", "/");
  if (!activePath) return false;
  const normalized = path.replaceAll("\\", "/");
  return (
    activePath === normalized ||
    activePath.endsWith(`/${normalized}`) ||
    normalized.endsWith(`/${activePath}`)
  );
}

async function deleteManagedPlan(path: string) {
  const relative = managedPlanRelativePath(path);
  if (!relative) {
    noticeGentle("Only managed plan files can be deleted this way.");
    return;
  }
  if (isActivePlanPath(relative) && planPanelState?.sessionId) {
    desktop.sendToChat("desktop/planAction", {
      sessionId: planPanelState.sessionId,
      action: "delete",
    });
    return;
  }
  const wasActive = isActivePlanPath(relative);
  const tab = openTabForPath(relative);
  const warning = managedPlanDeleteWarning(relative, {
    active: wasActive,
    running: wasActive && planPanelState?.running === true,
    status: tab ? planMarkdownStatus(tab.model.getValue()) : undefined,
  });
  if (!warning) {
    noticeGentle("Only managed plan files can be deleted this way.");
    return;
  }
  const choice = await askGentle("Delete managed plan?", warning, [
    { id: "cancel", label: "Cancel" },
    { id: "delete", label: "Delete managed plan", primary: true },
  ]);
  if (choice !== "delete") return;
  try {
    await desktop.deleteFile(relative);
    if (tab) await closeTabEverywhere(tab);
    managedPlanPaths = managedPlanPaths.filter((item) => item !== relative);
    syncPlanPanel(wasActive ? undefined : planPanelState);
    await refreshManagedPlans(true);
    await renderDir(".", tree, 0);
    watchOpenDirs();
    void refreshGit();
  } catch (error) {
    noticeGentle(
      error instanceof Error ? error.message : "Could not delete managed plan.",
    );
  }
}

async function deleteExplorerFile(path: string) {
  const tab = openTabForPath(path);
  if (tab && tab.model.getAlternativeVersionId() !== tab.savedVersion) {
    noticeGentle("Save or close the modified tab before deleting this file.");
    return;
  }
  const choice = await askGentle(
    "Delete file?",
    `Delete ${path}? This cannot be undone.`,
    [
      { id: "cancel", label: "Cancel" },
      { id: "delete", label: "Delete", primary: true },
    ],
  );
  if (choice !== "delete") return;

  try {
    await desktop.deleteFile(path);
    if (tab) await closeTabEverywhere(tab);
    await renderDir(".", tree, 0);
    watchOpenDirs();
  } catch (error) {
    noticeGentle(
      error instanceof Error ? error.message : "Could not delete file.",
    );
  }
}

async function createExplorerFile(directory: string) {
  const name = await askGentleInput("New file name", "");
  if (name === null) return;
  const filename = name.trim();
  if (!isSingleFileName(filename)) {
    noticeGentle("Enter a valid file name without path separators.");
    return;
  }

  const target = explorerChildPath(directory, filename);
  try {
    for (const ancestor of explorerAncestorDirectories(directory)) {
      openDirs.add(ancestor);
    }
    await desktop.createFile(target, "");
    watchOpenDirs();
    await renderDir(".", tree, 0);
    await openFile(target);
  } catch (error) {
    noticeGentle(
      error instanceof Error ? error.message : "Could not create file.",
    );
  }
}

function openExplorerContextActions(path: string, isDirectory: boolean) {
  selectedExplorerDirectory = explorerDirectoryForEntry(path, isDirectory);
  const managedPlan = !isDirectory && isManagedPlanPath(path);
  const choices: GentleChoice[] = isDirectory
    ? [
        { id: "create", label: "New File" },
        { id: "close-folder", label: "Close Folder", disabled: !activeProjectId },
        { id: "cancel", label: "Cancel" },
      ]
    : managedPlan
      ? [
          { id: "delete", label: "Delete managed plan", primary: true },
          { id: "close-folder", label: "Close Folder", disabled: !activeProjectId },
          { id: "cancel", label: "Cancel" },
        ]
      : [
          { id: "create", label: "New File in Folder" },
          { id: "rename", label: "Rename" },
          { id: "delete", label: "Delete", primary: true },
          { id: "close-folder", label: "Close Folder", disabled: !activeProjectId },
          { id: "cancel", label: "Cancel" },
        ];
  void askGentle(
    isDirectory ? "Folder actions" : "File actions",
    path,
    choices,
  ).then((action) => {
    if (action === "create") {
      void createExplorerFile(selectedExplorerDirectory);
    } else if (action === "rename" && !isDirectory) {
      void renameExplorerFile(path);
    } else if (action === "delete" && !isDirectory) {
      if (isManagedPlanPath(path)) void deleteManagedPlan(path);
      else void deleteExplorerFile(path);
    } else if (action === "close-folder" && activeProjectId) {
      runShortcut("close-folder");
    }
  });
}

function wireExplorerOperations() {
  byId<HTMLButtonElement>("explorer-new-file").onclick = () =>
    void createExplorerFile(selectedExplorerDirectory);
}

async function renderDir(dir: string, container: HTMLElement, depth: number) {
  const projectId = activeProjectId;
  const entries = await desktop.list(dir);
  if (projectId !== activeProjectId) return;
  const focusedPath =
    document.activeElement instanceof HTMLElement &&
    container.contains(document.activeElement)
      ? document.activeElement.dataset.path
      : undefined;
  container.dataset.dir = dir;
  container.dataset.depth = String(depth);
  container.replaceChildren(
    ...entries.map((entry) => {
      const path = dir && dir !== "." ? `${dir}/${entry.name}` : entry.name;
      const wrapper = document.createElement("div");
      const node = document.createElement("div");
      node.className = "node";
      node.style.paddingLeft = `${14 + depth * 14}px`;
      node.dataset.path = path;
      node.setAttribute("role", "treeitem");
      node.tabIndex = 0;
      if (entry.isDir) {
        node.setAttribute("aria-expanded", "false");
      }
      const twisty = document.createElement("span");
      twisty.className = "twisty";
      twisty.innerHTML = entry.isDir ? chevronIcon : "";
      const label = document.createElement("span");
      label.className = "label";
      label.textContent = entry.name;
      const icon = element("span", "icon");
      icon.innerHTML = entry.isDir
        ? folderIcon(entry.name, false)
        : fileIcon(entry.name);
      node.append(twisty, icon, label);
      node.title = entry.name;
      node.onfocus = () => {
        selectedExplorerDirectory = explorerDirectoryForEntry(
          path,
          entry.isDir,
        );
      };
      node.oncontextmenu = (event) => {
        event.preventDefault();
        openExplorerContextActions(path, entry.isDir);
      };
      wrapper.append(node);
      if (entry.isDir) {
        const children = document.createElement("div");
        children.hidden = true;
        wrapper.append(children);
        const show = async (opening: boolean) => {
          icon.innerHTML = folderIcon(entry.name, opening);
          node.classList.toggle("open", opening);
          node.setAttribute("aria-expanded", String(opening));
          children.hidden = !opening;
          if (opening) {
            await renderDir(path, children, depth + 1);
          }
        };
        if (openDirs.has(path)) void show(true);
        node.onclick = async () => {
          const opening = Boolean(children.hidden);
          if (opening) openDirs.add(path);
          else openDirs.delete(path);
          watchOpenDirs();
          await show(opening);
        };
      } else {
        node.onclick = () => void openFile(path);
      }
      node.onkeydown = (event) => {
        if (
          event.key === "ContextMenu" ||
          (event.shiftKey && event.key === "F10")
        ) {
          event.preventDefault();
          openExplorerContextActions(path, entry.isDir);
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          node.click();
        }
        const expanded = node.getAttribute("aria-expanded");
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const nodes = [...tree.querySelectorAll<HTMLElement>(".node")].filter(
            (item) => item.checkVisibility(),
          );
          const step = event.key === "ArrowDown" ? 1 : -1;
          nodes[nodes.indexOf(node) + step]?.focus();
        } else if (event.key === "ArrowRight" && expanded === "false") {
          event.preventDefault();
          node.click();
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          if (expanded === "true") node.click();
          else
            (container.previousElementSibling as HTMLElement | null)?.focus();
        }
      };
      return wrapper;
    }),
  );
  if (focusedPath !== undefined) {
    container
      .querySelector<HTMLElement>(
        `.node[data-path="${CSS.escape(focusedPath)}"]`,
      )
      ?.focus();
  }
  // Re-apply the open-file highlight: refresh/project switch rebuild nodes.
  renderTabs();
}

const providerLabels: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Google Gemini",
  openrouter: "OpenRouter",
  mistral: "Mistral",
  deepseek: "DeepSeek",
  groq: "Groq",
  "openai-compatible": "OpenAI-compatible",
  ollama: "Ollama (legacy)",
  llamarack: "LlamaRack / llama.cpp",
};

function cleanEntryTitle(title: string, device?: string): string {
  let clean = title.replace(/ \(SSH: .+\)$/, "");
  if (device && clean.endsWith(` (${device})`))
    clean = clean.slice(0, -device.length - 3);
  return clean.trim();
}
function deviceDisplayName(value?: string, fallback = "SSH"): string {
  return value
    ? modelDisplayName({ id: value, title: value, device: value })
    : fallback;
}
function providerModelIdentity(
  provider: ProviderInfo,
  model: string,
  deviceOverride?: string,
): ModelIdentity {
  const info = provider.modelInfo;
  const title = cleanEntryTitle(provider.title, provider.originName);
  const generic =
    [
      "Local",
      "Local-OpenAI",
      "local openai",
      "Custom provider",
      "OpenAI",
      providerLabels[provider.provider],
    ].includes(title) || /^local(?:[- ]openai)?$/i.test(title);
  return {
    ...info,
    id: model,
    title: generic || title === model ? info?.title : title,
    device:
      deviceOverride ??
      info?.device ??
      provider.originName ??
      (provider.local ? "This PC" : undefined),
    providerLabel: providerLabels[provider.provider] ?? provider.provider,
    contextLength:
      info?.contextLength ?? provider.modelOverrides?.[model]?.contextLength,
    apiBase: provider.origin === "ssh" ? undefined : provider.apiBase,
  };
}
function providerModelNames(
  provider: ProviderInfo,
  deviceOverride?: string,
): string[] {
  return modelDisplayNames(
    provider.models.map((model) =>
      providerModelIdentity(provider, model, deviceOverride),
    ),
  );
}
function chatModelIdentity(model: ChatModel): ModelIdentity {
  const device = model.device ?? model.modelInfo?.device ?? model.originName;
  return {
    ...model.modelInfo,
    id: model.modelInfo?.id ?? model.key ?? model.title,
    displayName: model.displayName ?? model.modelInfo?.displayName,
    title: /^local(?:[- ]openai)?$/i.test(
      cleanEntryTitle(model.title, device),
    )
      ? undefined
      : cleanEntryTitle(model.title, device).replace(/ \([^)]*\)$/, ""),
    device,
    providerLabel: providerLabels[model.provider] ?? model.provider,
    contextLength: model.contextLength ?? model.modelInfo?.contextLength,
    slot: model.slot ?? model.modelInfo?.slot,
    replica: model.replica ?? model.modelInfo?.replica,
    parallel: model.parallel ?? model.modelInfo?.parallel,
    accelerator: model.accelerator ?? model.modelInfo?.accelerator,
    apiBase: model.origin === "ssh" ? undefined : model.apiBase,
  };
}
// Marked examples only: placeholder text, never defaults or logic.
const modelPlaceholders: Record<string, string> = {
  openai: "Example: model-id-from-provider-docs",
  anthropic: "Example: model-id-from-provider-docs",
  gemini: "Example: model-id-from-provider-docs",
  openrouter: "Example: provider/model-id",
  mistral: "Example: model-id-from-provider-docs",
  deepseek: "Example: model-id-from-provider-docs",
  groq: "Example: model-id-from-provider-docs",
  "openai-compatible": "Example: my-model",
  ollama: "Leave empty to use every model on the server",
  llamarack: "Leave empty to discover models from the server",
};

const tree = byId("tree");
const overlays = ["settings", "palette", "folder-browser"].map((id) =>
  byId(id),
);

let modelState: ModelState | undefined;

const selectSignatures = new WeakMap<HTMLSelectElement, string>();
function setSelectOptions(
  select: HTMLSelectElement,
  options: HTMLOptionElement[],
) {
  const signature = options
    .map(
      (o) =>
        `${o.value}\u0000${o.textContent}\u0000${o.selected}\u0000${o.disabled}`,
    )
    .join("\u0001");
  if (selectSignatures.get(select) === signature) return;
  // Never rebuild the focused select: that closes its open dropdown.
  if (document.activeElement === select) return;
  selectSignatures.set(select, signature);
  select.replaceChildren(...options);
}

function renderSettingsState() {
  // Settings can open before a workspace is ready, or from Home after
  // leaving a workspace. Only an active workspace can receive changes.
  const ready = Boolean(activeProjectId && modelState);
  for (const select of document.querySelectorAll<HTMLSelectElement>(
    ".task-models select, #config-profile",
  )) {
    select.disabled = !ready;
    select.title = ready ? "" : "Open a folder to choose models";
  }
  byId<HTMLButtonElement>("auto-compact").disabled = !ready;
  if (!activeProjectId || !modelState) {
    byId<HTMLInputElement>("compact-threshold").disabled = true;
    return;
  }
  const profile = byId<HTMLSelectElement>("config-profile");
  setSelectOptions(profile, [
    ...modelState.profiles.map((p) =>
      Object.assign(element("option", "", p.title), {
        value: p.id,
        selected: p.id === modelState!.selectedProfileId,
      }),
    ),
    Object.assign(element("option", "", "+ New config..."), {
      value: "__new__",
    }),
  ]);
  for (const select of document.querySelectorAll<HTMLSelectElement>(
    ".task-models select",
  )) {
    const role = modelState.roles[select.dataset.role!];
    const canOff = ["autocomplete", "embed", "imageDescription"].includes(
      select.dataset.role!,
    );
    const displayNames = modelDisplayNames(
      (role?.models ?? []).map(chatModelIdentity),
    );
    const qualify = (m: ChatModel, index: number) => {
      const clean = displayNames[index];
      if (m.origin === "ssh") {
        const device = deviceDisplayName(
          m.device ?? m.modelInfo?.device ?? m.originName,
        );
        return clean.includes(device) ? clean : `${clean} · ${device}`;
      }
      const { kind } = modelLocation(
        m.provider,
        m.apiBase,
        "",
        [],
        m.origin,
        m.originName,
      );
      const where =
        m.provider === "transformers.js"
          ? "built in"
          : kind === "ssh"
            ? ""
            : kind === "local"
              ? "local"
              : (providerLabels[m.provider] ?? m.provider).toLowerCase();
      return where && !clean.toLowerCase().includes(where)
        ? `${clean} · ${where}`
        : clean;
    };
    setSelectOptions(select, [
      ...(canOff || (!role?.selected && role?.models.length)
        ? [
            Object.assign(
              element("option", "", canOff ? "Off" : "Choose a model"),
              {
                value: "",
                selected: !role?.selected,
                disabled: !canOff,
              },
            ),
          ]
        : []),
      ...(role?.models.length
        ? role.models.map((m, index) =>
            Object.assign(element("option", "", qualify(m, index)), {
              value:
                select.dataset.role === "imageDescription"
                  ? m.title
                  : (m.key ?? m.title),
              selected:
                (select.dataset.role === "imageDescription"
                  ? m.title
                  : (m.key ?? m.title)) === role.selected,
            }),
          )
        : canOff
          ? []
          : [Object.assign(element("option", "", "Off"), { value: "" })]),
    ]);
    select.disabled = !role?.models.length && !canOff;
  }
  const { enabled, thresholdPercent } = modelState.autoCompact;
  byId("auto-compact").setAttribute("aria-checked", String(enabled));
  byId<HTMLInputElement>("compact-threshold").value = String(thresholdPercent);
  byId<HTMLInputElement>("compact-threshold").disabled = !enabled;
  byId("compact-threshold-value").textContent = `${thresholdPercent}%`;
}

const LEGACY_OLLAMA_STORAGE_KEY = "akho.legacyOllamaEnabled";
let existingLegacyOllama = false;
function legacyOllamaEnabled() {
  try {
    return localStorage.getItem(LEGACY_OLLAMA_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}
function syncLegacyOllamaUi(legacy: boolean) {
  const visible = legacy || existingLegacyOllama || legacyOllamaEnabled();
  byId("ollama-edit").hidden = !visible;
  const providerOption = byId<HTMLSelectElement>("provider-kind").querySelector<HTMLOptionElement>("option[value=ollama]");
  if (providerOption) providerOption.hidden = providerOption.disabled = !visible;
  const startOption = byId<HTMLSelectElement>("ssh-mode").querySelector<HTMLOptionElement>("option[value=start]");
  if (startOption) startOption.hidden = startOption.disabled = !visible;
  if (!visible) return;
  wireOllamaParallel();
  if (
    !ollamaParallelDirty &&
    !ollamaParallelSaveGate.saving &&
    ollamaParallelLoadedScope === null
  ) {
    void loadOllamaParallel();
  }
}

function applySettingsSearch(query: string) {
  const q = query.trim().toLowerCase();
  const section = document.querySelector<HTMLElement>(
    '#settings-nav [aria-current="true"]',
  )?.dataset.section;
  const blocks = document.querySelectorAll<HTMLElement>(
    "#settings-form .setting-block",
  );
  for (const block of blocks) {
    if (section) block.hidden = !q && block.dataset.section !== section;
  }
  byId("settings-search-status").textContent = filterSettings(blocks, q);
  byId("settings-main").scrollTop = 0;
}

function leaveConfigTab() {
  if (!settingsMain.dataset.tab) return;
  desktop.setChatVisible(false);
  delete settingsMain.dataset.tab;
  syncChatBounds();
  desktop.sendToChat("navigateTo", { path: "/" });
}

function showSettingsSection(button: HTMLButtonElement, fromChat = false) {
  const { section, configTab } = button.dataset;
  for (const other of settingsButtons) {
    other.removeAttribute("aria-current");
    other.tabIndex = other === button ? 0 : -1;
  }
  button.setAttribute("aria-current", "true");
  button.scrollIntoView({ block: "nearest" });
  const search = byId<HTMLInputElement>("settings-search");
  if (search.value) {
    search.value = "";
    applySettingsSearch("");
  }
  search.disabled = !!configTab;
  settingsMain.scrollTop = 0;
  if (configTab) {
    settingsMain.dataset.tab = configTab;
    syncChatBounds();
    if (!fromChat) {
      desktop.sendToChat("navigateTo", { path: `/config?tab=${configTab}` });
    }
    return;
  }
  leaveConfigTab();
  for (const block of document.querySelectorAll<HTMLElement>(
    "#settings-form .setting-block",
  )) {
    block.hidden = block.dataset.section !== section;
  }
}

function connectSettings(projectId: string) {
  const channel = new BroadcastChannel(`settings:${projectId}`);
  channel.onmessage = ({ data }) => {
    if (data === "back") {
      if (settingsMain.dataset.tab) {
        delete settingsMain.dataset.tab;
        closeOverlays();
      }
      return;
    }
    if (data === "navigation" && settingsMain.dataset.tab) {
      desktop.sendToChat("desktop/focusSettings", "navigation");
      byId("settings-nav")
        .querySelector<HTMLElement>("[aria-current]")
        ?.focus();
      return;
    }
    const button =
      settingsButtons.find(
        (item) =>
          item.dataset.configTab && item.dataset.configTab === data?.tab,
      ) ??
      (data?.tab === "models"
        ? settingsButtons.find((item) => item.dataset.section === "models")
        : undefined);
    if (!button) return;
    if (!data.fromWorkbench) {
      if (settings.hidden) void openSettings(button, true);
      else showSettingsSection(button, true);
      if (!button.dataset.configTab) channel.postMessage("dismiss");
    }
    if (settingsMain.dataset.tab === data.tab) {
      desktop.setChatVisible(true);
      if (!data.fromWorkbench)
        desktop.sendToChat("desktop/focusSettings", "content");
    }
  };
  return channel;
}

// MCP info cards live here, centered at center bottom, outside
// the chat section. Chat forwards them over BroadcastChannel, the
// same mechanism as settings. Cards and behavior are unchanged.
const mcpNoticeStore = new McpNoticeStore();
const mcpNoticeTimers = new Map<string, ReturnType<typeof setTimeout>>();

function renderMcpNotices() {
  const container = byId("mcp-notices");
  container.replaceChildren(
    ...mcpNoticeStore.visible().map((notice) => {
      const card = element("div", "mcp-notice");
      card.dataset.level = notice.level;
      card.setAttribute("role", "status");
      const dismiss = () => {
        mcpNoticeStore.remove(notice.dedupeKey);
        renderMcpNotices();
      };
      const head = element("div", "mcp-notice-head");
      const icon = element(
        "span",
        "mcp-notice-icon",
        notice.level === "success"
          ? "\u2713"
          : notice.level === "error"
            ? "\u00d7"
            : "i",
      );
      icon.setAttribute("aria-hidden", "true");
      const body = element("div");
      if (notice.title) {
        body.append(element("div", "mcp-notice-title", notice.title));
      }
      if (notice.progress !== null) {
        body.append(
          element(
            "div",
            "mcp-notice-message",
            notice.message.replace(" tools available.", " tools"),
          ),
        );
      }
      const close = element("button", "mcp-notice-close", "\u00d7");
      close.setAttribute("aria-label", "Dismiss");
      close.onclick = dismiss;
      head.append(icon, body, close);
      card.append(head);
      if (notice.progress !== undefined) {
        const bar = element("div", "mcp-notice-progress");
        const fill = element("div");
        if (notice.progress === null) fill.className = "connecting";
        else fill.style.width = `${Math.round(notice.progress * 100)}%`;
        bar.append(fill);
        card.append(bar);
      }
      const actions = element("div", "mcp-notice-actions");
      if (notice.details) {
        const details = element("code", "mcp-notice-details", notice.details);
        details.hidden = true;
        const toggle = element("button", "", "Details");
        toggle.onclick = () => {
          details.hidden = !details.hidden;
          toggle.textContent = details.hidden ? "Details" : "Hide details";
        };
        card.append(details);
        actions.append(toggle);
      }
      if (notice.level === "error") {
        const copy = element("button", "", "Copy details");
        copy.onclick = async () => {
          try {
            await navigator.clipboard.writeText(
              [notice.title, notice.message, notice.details]
                .filter(Boolean)
                .join("\n\n"),
            );
          } catch {
            copy.textContent = "Copy failed";
          }
        };
        const logs = element("button", "", "View logs");
        logs.onclick = showLogs;
        actions.append(copy, logs);
      }
      for (const action of notice.actions ?? []) {
        if (action.href) {
          // Approval link: opens in the system browser via the
          // window-open handler. Card stays until auth resolves.
          const link = element(
            "a",
            action.style === "primary" ? "primary" : "",
            action.label,
          );
          link.href = action.href;
          link.target = "_blank";
          link.rel = "noreferrer";
          actions.append(link);
          continue;
        }
        const button = element(
          "button",
          action.style === "primary" ? "primary" : "",
          action.label,
        );
        button.onclick = () => {
          if (action.id.startsWith("mcp-retry:")) {
            mcpNoticeChannel?.postMessage({
              retry: action.id.slice("mcp-retry:".length),
            });
          }
          dismiss();
        };
        actions.append(button);
      }
      if (actions.childElementCount) card.append(actions);
      return card;
    }),
  );
}

// SSH approval requests surface in the same compact cards, outside
// the chat write section, never only in terminal logs or Settings.
async function syncSshApprovalNotices() {
  const info = await desktop.settings();
  for (const provider of info.providers) {
    if (!provider.ssh) continue;
    const notice = sshApprovalNotice(
      provider.id,
      scrubPlaceholderAliases(provider.title),
      provider.sshStatus,
    );
    if (notice) mcpNoticeStore.upsert(notice);
    else mcpNoticeStore.remove(`ssh-approval:${provider.id}`);
  }
  renderMcpNotices();
}

function connectMcpNotices(projectId: string) {
  const channel = new BroadcastChannel(`mcp-notices:${projectId}`);
  channel.onmessage = ({ data }) => {
    if (typeof data?.dismiss === "string") {
      mcpNoticeStore.remove(data.dismiss);
      renderMcpNotices();
      return;
    }
    const notice = data?.notice as McpNotice | undefined;
    if (!notice?.dedupeKey || !notice.message) return;
    mcpNoticeStore.upsert(notice);
    renderMcpNotices();
    clearTimeout(mcpNoticeTimers.get(notice.dedupeKey));
    const auto = mcpNoticeAutoDismissMs(notice);
    if (auto > 0) {
      mcpNoticeTimers.set(
        notice.dedupeKey,
        setTimeout(() => {
          mcpNoticeStore.remove(notice.dedupeKey);
          renderMcpNotices();
        }, auto),
      );
    }
  };
  return channel;
}

function wireSettingsPage() {
  byId<HTMLSelectElement>("config-profile").onchange = (event) => {
    const value = (event.target as HTMLSelectElement).value;
    if (value === "__new__") {
      desktop.sendToChat("desktop/newConfig", undefined);
      renderSettingsState();
      return;
    }
    desktop.sendToChat("desktop/selectProfile", { id: value });
  };
  for (const select of document.querySelectorAll<HTMLSelectElement>(
    ".task-models select",
  )) {
    select.onchange = () => {
      if (select.dataset.role === "imageDescription") {
        desktop.sendToChat("desktop/updateSharedConfig", {
          imageDescriptionModel: select.value,
        });
        return;
      }
      const roles =
        select.dataset.role === "edit"
          ? ["edit", "apply"]
          : [select.dataset.role!];
      for (const role of roles) {
        desktop.sendToChat("desktop/selectModel", {
          role,
          title: select.value,
        });
      }
    };
  }
  byId("auto-compact").onclick = () => {
    const enabled =
      byId("auto-compact").getAttribute("aria-checked") !== "true";
    byId("auto-compact").setAttribute("aria-checked", String(enabled));
    byId<HTMLInputElement>("compact-threshold").disabled = !enabled;
    desktop.sendToChat("desktop/updateSharedConfig", {
      autoCompactEnabled: enabled,
    });
  };
  const threshold = byId<HTMLInputElement>("compact-threshold");
  threshold.oninput = () => {
    byId("compact-threshold-value").textContent = `${threshold.value}%`;
  };
  threshold.onchange = () =>
    desktop.sendToChat("desktop/updateSharedConfig", {
      autoCompactThresholdPercent: Number(threshold.value),
    });
  byId("server-add").onclick = byId("server-ssh").onclick = (event) => {
    const add = byId<HTMLDetailsElement>("provider-add");
    resetProviderForm();
    add.open = true;
    if (event.currentTarget === byId("server-ssh")) {
      add.querySelector<HTMLButtonElement>('[data-connection="ssh"]')!.click();
      byId("ssh-host").focus();
    }
    add.scrollIntoView({ block: "nearest" });
  };
  for (const button of settingsButtons) {
    button.onclick = () => showSettingsSection(button);
  }
  byId("settings-nav").onkeydown = (event) => {
    const buttons = settingsButtons.filter((button) => !button.disabled);
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    if (event.key === "Tab" && !event.shiftKey && settingsMain.dataset.tab) {
      event.preventDefault();
      desktop.sendToChat("desktop/focusSettings", "content");
      settingsChannel?.postMessage("content");
      return;
    }
    const next = {
      ArrowDown: (index + 1) % buttons.length,
      ArrowUp: (index + buttons.length - 1) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons[next].focus();
    buttons[next].click();
  };
  byId<HTMLInputElement>("settings-search").oninput = (event) =>
    applySettingsSearch((event.target as HTMLInputElement).value);
  byId("settings-show-logs").onclick = showLogs;
  byId("settings-copy-logs").onclick = () => void desktop.copyLogs();
  byId("settings-save-logs").onclick = () => void desktop.saveLogs();
}

const modelIcons = {
  local:
    '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  ssh: '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 9l2 2-2 2M11 13h4M8 20h8M12 16v4"/></svg>',
  remote:
    '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
  cloud:
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z"/></svg>',
};

function modelLocation(
  provider: string,
  apiBase: string | undefined,
  ollamaUrl: string,
  providers: ProviderInfo[] = [],
  origin?: string,
  originName?: string,
) {
  return sidebarModelLocation(
    provider,
    apiBase,
    ollamaUrl,
    providerLabels,
    providers,
    origin,
    originName,
  );
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
) {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function pcIcon(cloud = false) {
  const icon = element("span", "pc-icon");
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML = cloud
    ? '<svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.2 8.6 4.5 4.5 0 0 0 7 18z"/></svg>'
    : '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
  return icon;
}
function modelIcon() {
  const icon = element("span", "model-icon");
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML =
    '<svg viewBox="0 0 24 24"><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/></svg>';
  return icon;
}
function pcRowEl(label: string, status: string, tone: string) {
  const row = element("div", `provider pc-row ${tone}`);
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", tone === "cloud" ? `Cloud, ${status}` : `PC ${label}, ${status}`);
  row.title = row.getAttribute("aria-label") ?? "";
  row.dataset.deviceTone = tone;
  const text = element("div", "provider-text");
  text.append(
    element("span", "provider-name", label),
    element("span", "muted server-subline", status),
  );
  row.append(pcIcon(tone === "cloud"), text);
  return row;
}
function modelRowEl(name: string, where: string) {
  const row = element("div", "provider model-row");
  row.setAttribute("aria-label", `Model ${name} on ${where}`);
  row.title = `Model ${name} on ${where}`;
  const text = element("div", "provider-text");
  text.append(element("span", "provider-name", name));
  row.append(modelIcon(), text);
  return row;
}

function setOverlay(
  overlay: HTMLElement | undefined,
  switchingProject = false,
) {
  const leavingSettings = !settings.hidden && overlay !== settings;
  if (switchingProject && settingsMain.dataset.tab) {
    settingsChannel?.postMessage("dismiss");
    delete settingsMain.dataset.tab;
  } else if (leavingSettings) {
    leaveConfigTab();
  }
  for (const el of overlays) {
    el.hidden = el !== overlay;
  }
  // Settings is a page below the topbar, not a modal over it: keep the
  // topbar (theme toggle, search, menus, project tabs) controllable while
  // Settings is open, and inert only the workspace regions it covers.
  for (const child of app.children) {
    if (child instanceof HTMLElement && child.id !== "topbar") {
      child.inert = overlay === settings;
    }
  }
  if (leavingSettings) syncChatBounds();
  desktop.setChatVisible(!overlay);
  if (leavingSettings && !overlay && !switchingProject) {
    if (settingsOpener) {
      desktop.sendToChat("desktop/focusSettings", "navigation");
      settingsOpener.focus({ preventScroll: true });
    } else {
      desktop.sendToChat("desktop/focusSettings", "content");
      desktop.sendToChat("focusContinueInputWithoutClear", undefined);
    }
  }
}

function closeOverlays() {
  resetWorkspaceSearch();
  setOverlay(undefined);
  byId("file-menu").hidden = true;
  byId("menu-file").setAttribute("aria-expanded", "false");
}

let folderBrowserPath = "";
let folderBrowserParent: string | null = null;
let folderBrowserEntries: { name: string; path: string; isDir: boolean }[] = [];
let folderBrowserSelected = "";
let folderBrowserPreviousHeading: string | null = null;
let folderSwitching = false;
let folderBrowserView: "list" | "grid" =
  localStorage.getItem("akho.folderBrowserView") === "grid" ? "grid" : "list";

function folderBrowserOpenTarget(): string {
  const typed = byId<HTMLInputElement>("folder-browser-input").value.trim();
  return typed || folderBrowserSelected || folderBrowserPath;
}

function updateFolderBrowserOpenButton() {
  const target = folderBrowserOpenTarget();
  const button = byId("folder-browser-open");
  button.textContent =
    target && target !== folderBrowserPath
      ? "Open selected folder"
      : "Open this folder";
  button.title = target ? `Open ${target}` : "Open this folder";
}

function renderFolderBreadcrumb(path: string) {
  const nav = byId("folder-browser-breadcrumb");
  const parts = path.split("/").filter(Boolean);
  const crumbs: { label: string; path: string }[] = [{ label: "/", path: "/" }];
  parts.forEach((part, i) =>
    crumbs.push({ label: part, path: "/" + parts.slice(0, i + 1).join("/") }),
  );
  nav.replaceChildren(
    ...crumbs.flatMap((crumb, i) => {
      const button = element("button", "", crumb.label);
      button.type = "button";
      button.title = crumb.path;
      if (i === crumbs.length - 1) button.setAttribute("aria-current", "page");
      button.onclick = () => void showOpenFolder(crumb.path);
      return i ? [element("span", "crumb-sep", "/"), button] : [button];
    }),
  );
}

function renderFolderEntries() {
  const list = byId("folder-browser-list");
  const filter = byId<HTMLInputElement>("folder-browser-filter")
    .value.trim()
    .toLowerCase();
  list.classList.toggle("grid", folderBrowserView === "grid");
  byId("folder-browser-view-list").setAttribute(
    "aria-pressed",
    String(folderBrowserView === "list"),
  );
  byId("folder-browser-view-grid").setAttribute(
    "aria-pressed",
    String(folderBrowserView === "grid"),
  );
  const entries = folderBrowserEntries.filter(
    (entry) => !filter || entry.name.toLowerCase().includes(filter),
  );
  if (!entries.length) {
    list.replaceChildren(
      element(
        "li",
        "muted",
        filter ? "No entries match the filter." : "Empty folder.",
      ),
    );
    return;
  }
  list.replaceChildren(
    ...entries.map((entry) => {
      const item = element(
        "li",
        entry.isDir ? "folder-entry" : "file-entry muted",
      );
      item.title = entry.path;
      item.tabIndex = 0;
      item.setAttribute("role", "option");
      item.setAttribute(
        "aria-selected",
        String(folderBrowserSelected === entry.path),
      );
      item.classList.toggle("selected", folderBrowserSelected === entry.path);
      const icon = element("span", "folder-entry-icon");
      icon.innerHTML = entry.isDir
        ? folderIcon(entry.name, false)
        : fileIcon(entry.name);
      const meta = entry.isDir
        ? "Folder"
        : entry.name.includes(".")
          ? entry.name.split(".").pop()!.toUpperCase() + " file"
          : "File";
      item.append(
        icon,
        element(
          "span",
          "folder-entry-name",
          entry.isDir ? entry.name + "/" : entry.name,
        ),
        element("span", "folder-entry-meta", meta),
      );
      const select = () => {
        folderBrowserSelected = entry.isDir ? entry.path : "";
        byId<HTMLInputElement>("folder-browser-input").value =
          folderBrowserSelected || folderBrowserPath;
        updateFolderBrowserOpenButton();
        for (const child of list.children) {
          const el = child as HTMLElement;
          const selected = el.title === folderBrowserSelected;
          el.classList.toggle("selected", selected);
          el.setAttribute("aria-selected", String(selected));
        }
      };
      item.onclick = select;
      item.ondblclick = () => {
        if (entry.isDir) void showOpenFolder(entry.path);
      };
      item.onkeydown = (event) => {
        if (event.key === "Enter" && entry.isDir) {
          event.preventDefault();
          void openFolderEntry(entry.path);
        } else if (event.key === " ") {
          event.preventDefault();
          select();
        }
      };
      return item;
    }),
  );
}

function cancelOpenFolder() {
  // Browsing never activates a workspace, so the previous heading and
  // tree are still live. Restore the heading text defensively and close.
  if (folderBrowserPreviousHeading !== null) {
    byId("workspace-name").textContent = folderBrowserPreviousHeading;
  }
  folderBrowserSelected = "";
  closeOverlays();
}

async function showOpenFolder(path?: string) {
  byId("file-menu").hidden = true;
  if (path === undefined) {
    const shown = document.getElementById("workspace-path")?.textContent?.trim();
    path = shown && shown.startsWith("/") ? shown : "";
  }
  if (byId("folder-browser").hidden) {
    folderBrowserPreviousHeading = byId("workspace-name").textContent;
  }
  setOverlay(byId("folder-browser"));
  const note = byId("folder-browser-note");
  const list = byId("folder-browser-list");
  try {
    const listing = await desktop.browseFolders(path);
    folderBrowserPath = listing.path;
    folderBrowserParent = listing.parent;
    folderBrowserEntries = listing.entries;
    folderBrowserSelected = "";
    byId("folder-browser-path").textContent = listing.path;
    byId<HTMLInputElement>("folder-browser-input").value = listing.path;
    byId<HTMLInputElement>("folder-browser-filter").value = "";
    const depth = listing.path.split("/").filter(Boolean).length;
    note.textContent =
      (depth <= 1 ? "System folder. " : "") +
      "The agent can write in the opened folder wherever your OS user can. Only open folders you trust. Single click selects, double-click or Go browses, Enter or Open opens the typed, selected, or current folder.";
    note.title = listing.warning ?? "";
    renderFolderBreadcrumb(listing.path);
    renderFolderEntries();
    updateFolderBrowserOpenButton();
  } catch (error) {
    note.textContent = String((error as Error)?.message ?? error);
    list.replaceChildren();
  }
}

async function confirmReplaceFolder(path: string): Promise<boolean> {
  const current = document
    .getElementById("workspace-path")
    ?.textContent?.trim();
  if (!activeProjectId || current === path) return true;
  const dirty = tabs.filter(
    (tab) => tab.model.getAlternativeVersionId() !== tab.savedVersion,
  );
  const running = planPanelState?.running === true;
  if (!dirty.length && !running) return true;
  const choices: GentleChoice[] = [];
  if (dirty.length) {
    choices.push({ id: "save", label: "Save all and open", primary: true });
    choices.push({ id: "discard", label: "Discard unsaved and open" });
  } else {
    choices.push({ id: "stop", label: "Stop run and open", primary: true });
  }
  choices.push({ id: "cancel", label: "Cancel" });
  const details = [
    dirty.length
      ? `Unsaved files: ${dirty.map((tab) => tab.path).join(", ")}.`
      : "",
    running ? "A run is active and will stop." : "",
    "Opening the new folder replaces the current folder. Chat history is preserved.",
  ]
    .filter(Boolean)
    .join(" ");
  const choice = await askGentle("Replace current folder?", details, choices);
  if (choice === "save") {
    for (const tab of dirty) await saveTab(tab, desktop, confirm);
    return dirty.every(
      (tab) => tab.model.getAlternativeVersionId() === tab.savedVersion,
    );
  }
  return choice === "discard" || choice === "stop";
}

async function openFolderEntry(path: string) {
  const depth = path.split("/").filter(Boolean).length;
  if (
    depth <= 1 &&
    !window.confirm(
      `Open ${path} as a workspace? The agent will be able to write wherever your OS user permissions allow, including system folders.`,
    )
  ) {
    return;
  }
  try {
    if (!(await confirmReplaceFolder(path))) return;
    folderSwitching = true;
    await new Promise((resolve) => setTimeout(resolve, 200));
    const entry = await desktop.openFolderPath(path);
    const shown = entry.displayPath ?? entry.hostPath ?? entry.path;
    const deadline = Date.now() + 5000;
    while (
      document.getElementById("workspace-path")?.textContent?.trim() !==
        shown &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (
      document.getElementById("workspace-path")?.textContent?.trim() !== shown
    ) {
      throw new Error(`Folder opened but Explorer did not switch to ${shown}`);
    }
    closeOverlays();
  } catch (error) {
    const message = String((error as Error)?.message ?? error);
    byId("folder-browser-note").textContent = message;
    noticeGentle(message);
  } finally {
    folderSwitching = false;
  }
}

async function refreshWelcomeModels() {
  const box = byId("welcome-models");
  const info = await desktop.settings().catch(() => null);
  const identities: ModelIdentity[] = [];
  const seen = new Set<string>();
  for (const provider of info?.providers ?? []) {
    for (const model of provider.models) {
      const identity = providerModelIdentity(provider, model);
      const key = identity.id + "|" + (identity.device ?? "");
      if (!seen.has(key)) {
        seen.add(key);
        identities.push(identity);
      }
    }
  }
  for (const model of info?.localInference?.models ?? []) {
    const identity: ModelIdentity = {
      ...info?.localInference?.modelInfo?.[model],
      id: model,
      device: "This PC",
      providerLabel:
        providerLabels[info?.localInference?.provider ?? ""] ??
        info?.localInference?.provider,
    };
    const key = identity.id + "|" + identity.device;
    if (!seen.has(key)) {
      seen.add(key);
      identities.push(identity);
    }
  }
  const models = modelDisplayNames(identities);
  if (!models.length) {
    box.replaceChildren(
      element(
        "p",
        "muted",
        "No model server models discovered yet. Connect LlamaRack / llama.cpp locally or via SSH in Settings.",
      ),
      Object.assign(
        element("button", "button secondary", "Open model servers"),
        {
          onclick: () => void openSettings(),
        },
      ),
    );
    return;
  }
  const list = element("ul", "model-list");
  list.append(
    ...models.map((name) => {
      const item = element("li");
      item.append(element("span", "dot ok"), element("span", "", name));
      return item;
    }),
  );
  box.replaceChildren(
    element(
      "p",
      "muted",
      "Discovered model servers. Pick a model in the chat composer.",
    ),
    list,
  );
}

async function renderRecent() {
  const recent = await desktop.recent();
  const list = byId("recent");
  if (!recent.length) {
    list.replaceChildren(
      element("li", "muted empty", "Folders you open appear here."),
    );
    return;
  }
  list.replaceChildren(
    ...recent.map((entry) => {
      const item = element("li", entry.exists ? "" : "missing");
      const open = element("button", "recent-open");
      const icon = element("span", "icon");
      icon.innerHTML = folderIcon(entry.name, false);
      const text = element("span", "recent-text");
      text.append(
        element("span", "recent-name", entry.name),
        element("span", "recent-path", entry.path),
      );
      open.append(icon, text);
      open.disabled = !entry.exists;
      open.onclick = () => void openFolderEntry(entry.path);
      const forget = element("button", "icon-button small forget");
      forget.title = "Remove from list";
      forget.setAttribute("aria-label", `Remove ${entry.name} from list`);
      forget.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" /></svg>';
      forget.onclick = async () => {
        await desktop.forgetRecent(entry.path);
        await renderRecent();
      };
      item.append(open, forget);
      return item;
    }),
  );
}

async function closeFolder(project: { id: string; name: string }) {
  const dirty = (
    projectTabs.get(project.id)?.tabs ??
    (project.id === activeProjectId ? tabs : [])
  ).some((t) => t.model.getAlternativeVersionId() !== t.savedVersion);
  const running =
    project.id === activeProjectId && planPanelState?.running === true;
  if (running) {
    const choice = await askGentle(
      "Run in progress",
      `A run is active in ${project.name}. Keep it running in the background, or stop it and close the folder? Chat history is preserved either way.`,
      [
        { id: "background", label: "Keep running in background" },
        { id: "stop-close", label: "Stop and close", primary: true },
        { id: "cancel", label: "Cancel" },
      ],
    );
    if (choice !== "stop-close") {
      return;
    }
  } else if (dirty) {
    const choice = await askGentle(
      "Unsaved files",
      `${project.name} has unsaved files. Save them before closing? Chat history is preserved.`,
      [
        { id: "save", label: "Save all and close", primary: true },
        { id: "close", label: "Discard and close" },
        { id: "keep", label: "Keep open" },
      ],
    );
    if (choice === "save") {
      for (const tab of tabs.filter(
        (entry) =>
          entry.model.getAlternativeVersionId() !== entry.savedVersion,
      )) {
        await saveTab(tab, desktop, confirm);
      }
      if (
        tabs.some(
          (entry) =>
            entry.model.getAlternativeVersionId() !== entry.savedVersion,
        )
      ) {
        return;
      }
    } else if (choice !== "close") {
      return;
    }
  }
  folderSwitching = true;
  try {
    await new Promise((resolve) => setTimeout(resolve, 200));
    await desktop.closeProject(project.id);
  } catch (error) {
    noticeGentle(
      error instanceof Error ? error.message : "Could not close folder.",
    );
  } finally {
    folderSwitching = false;
  }
}

function renderProjectTabs(state: ProjectState) {
  byId("home").classList.toggle("active", !state.activeId);
  const closeButton = byId<HTMLButtonElement>("file-menu-close");
  closeButton.disabled = !state.activeId;
  closeButton.setAttribute("aria-disabled", String(!state.activeId));
  const active = state.projects.find(
    (project) => project.id === state.activeId,
  );
  if (active) {
    byId("workspace-name").textContent = active.name;
    const shown = active.displayPath ?? active.hostPath ?? active.path;
    byId("workspace-name").title = shown;
    const pathEl = document.getElementById("workspace-path");
    if (pathEl) {
      pathEl.textContent = shown;
      pathEl.title = shown;
    }
  } else {
    byId("workspace-name").textContent = "";
    byId("workspace-name").title = "";
    const pathEl = document.getElementById("workspace-path");
    if (pathEl) {
      pathEl.textContent = "";
      pathEl.title = "";
    }
  }
}
function pruneProjectTabs(state: ProjectState) {
  const live = new Set(state.projects.map((p) => p.id));
  for (const [id, saved] of projectTabs) {
    if (live.has(id)) continue;
    saved.tabs.forEach((tab) => tab.model.dispose());
    editorGroupViewStates.deleteProject(id);
    const prefix = id + "::";
    for (const key of [...reviewModels.keys()]) {
      if (key.startsWith(prefix)) disposeReviewModelKey(key);
    }
    for (const [key] of reviewTabsByScope) {
      if (key.startsWith(prefix)) reviewTabsByScope.delete(key);
    }
    projectTabs.delete(id);
    navigationHistories.delete(id);
  }
}

async function switchProject(state: ProjectState) {
  if (state.activeId !== activeProjectId) {
    if (navigationTimer) clearTimeout(navigationTimer);
    recordCurrentNavigation();
    saveReviewViewState();
    for (const group of listEditorGroups(editorGroupsState)) {
      saveGroupViewState(group.id);
    }
    if (!settings.hidden) setOverlay(undefined, true);
    if (activeProjectId) {
      rememberReviewTabs();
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
    syncReviews(state.reviewState);
    syncPlanPanel(state.planState);
    return;
  }
  activeProjectId = state.activeId;
  openDirs.clear();
  resetWorkspaceSearch();
  gitState = undefined;
  gitDiff = undefined;
  gitCommitText = undefined;
  gitBusy = false;
  gitMessage = "";
  runtimeProblems = [];
  selectedProblemDetail = "";
  resetTerminals();
  settingsChannel?.close();
  settingsChannel = activeProjectId
    ? connectSettings(activeProjectId)
    : undefined;
  mcpNoticeChannel?.close();
  mcpNoticeStore.clear();
  renderMcpNotices();
  mcpNoticeChannel = activeProjectId
    ? connectMcpNotices(activeProjectId)
    : undefined;
  reviewQueue = [];
  reviewScope = state.reviewState;
  reviewTabState = restoreReviewTabs(activeProjectId, reviewScope);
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
  closeGitDiff();
  updateProblemsBadge();
  pruneProjectTabs(state);
  app.classList.toggle("home", !activeProjectId);
  syncEditorGroupLayout();
  syncAllGroupViews();
  renderReview();
  if (!activeProjectId) {
    if (openPanel === "terminal") showPanel(null);
    workspacePath = "";
    document.title = "Continue";
    tree.replaceChildren();
    desktop.watchDirs([]);
    await Promise.all([renderRecent(), refreshWelcomeModels()]);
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
  await renderDir(".", tree, 0);
  if (state.activeId !== activeProjectId) return;
  watchOpenDirs();
  void refreshGit();
  if (openPanel === "terminal") focusTerminal();
  syncChatBounds();
}

// Provider being edited in the connect form (3A), or null when adding.
// The form is write-only for keys: blank keeps, a value rotates,
// "Remove stored key" deletes. UI payloads carry hasKey only.
let editingProvider: ProviderInfo | null = null;
let editingModelIds = new Map<string, string>();

// Per-model context/output override rows, one per listed model.
// Blank means engine defaults. Values round-trip through
// modelOverrides helpers and are bounded again in main on save.
// Values typed in the current form session, preserved only across
// model-input changes. Cleared on every form reset so limits never
// leak from one provider into another with the same model name.
let preservedOverrideRows: Record<string, OverrideRowValues> = {};

function clearModelOverrideRows() {
  preservedOverrideRows = {};
  byId("provider-model-overrides").replaceChildren();
}

function renderModelOverrideRows(overrides?: ProviderInfo["modelOverrides"]) {
  const container = byId("provider-model-overrides");
  const listed = byId<HTMLInputElement>("provider-models")
    .value.split(",")
    .map((m) => m.trim())
    .filter(Boolean)
    .map((m) => editingModelIds.get(m) ?? m);
  if (overrides) {
    // Editing a provider: its stored limits are the whole state.
    preservedOverrideRows = {};
  } else {
    container
      .querySelectorAll<HTMLElement>("[data-override-model]")
      .forEach((row) => {
        preservedOverrideRows[row.dataset.overrideModel!] = {
          contextLength: row.querySelector<HTMLInputElement>(
            "[data-override-context]",
          )!.value,
          maxTokens: row.querySelector<HTMLInputElement>("[data-override-max]")!
            .value,
        };
      });
  }
  const models = modelsForOverrideRows(listed, overrides);
  const values = mergeOverrideRowValues(
    models,
    overrides,
    preservedOverrideRows,
  );
  container.replaceChildren(
    ...models.map((model, index) => {
      const display =
        [...editingModelIds.entries()].find(([, id]) => id === model)?.[0] ??
        scrubPlaceholderAliases(model);
      const row = element("div", "provider-model-override");
      row.dataset.overrideModel = model;
      const label = element(
        "span",
        "muted",
        model === "AUTODETECT"
          ? "Discovered models (AUTODETECT) limits (optional)"
          : `${display} limits (optional)`,
      );
      const context = document.createElement("input");
      context.id = `provider-model-context-${index}`;
      context.name = context.id;
      context.autocomplete = "off";
      context.type = "number";
      context.min = "256";
      context.max = String(Number.MAX_SAFE_INTEGER);
      context.placeholder = "Context, e.g. 131072";
      context.dataset.overrideContext = "";
      context.value = values[model].contextLength;
      context.setAttribute("aria-label", `${display} context length`);
      const max = document.createElement("input");
      max.id = `provider-model-max-${index}`;
      max.name = max.id;
      max.autocomplete = "off";
      max.type = "number";
      max.min = "256";
      max.max = "262144";
      max.placeholder = "Max output, e.g. 32768";
      max.dataset.overrideMax = "";
      max.value = values[model].maxTokens;
      max.setAttribute("aria-label", `${display} max output tokens`);
      row.append(label, context, max);
      return row;
    }),
  );
}

function readModelOverrides() {
  const rows: Record<string, OverrideRowValues> = {};
  byId("provider-model-overrides")
    .querySelectorAll<HTMLElement>("[data-override-model]")
    .forEach((row) => {
      rows[row.dataset.overrideModel!] = {
        contextLength: row.querySelector<HTMLInputElement>(
          "[data-override-context]",
        )!.value,
        maxTokens: row.querySelector<HTMLInputElement>("[data-override-max]")!
          .value,
      };
    });
  return collectModelOverrides(rows);
}

function resetProviderForm() {
  editingProvider = null;
  editingModelIds = new Map();
  byId<HTMLFormElement>("provider-form").reset();
  clearModelOverrideRows();
  renderModelOverrideRows();
  byId("provider-error").textContent = "";
  byId("provider-add-summary").textContent = "Connect a provider";
  byId("provider-submit").textContent = "Connect";
  byId<HTMLInputElement>("provider-key").placeholder = "sk-...";
  byId<HTMLInputElement>("provider-key").disabled = false;
  byId("provider-clear-key-label").hidden = true;
  const kind = byId<HTMLSelectElement>("provider-kind");
  kind.value = "llamarack";
  kind.dispatchEvent(new Event("change"));
}

function startEditProvider(provider: ProviderInfo) {
  resetProviderForm();
  editingProvider = provider;
  const kind = byId<HTMLSelectElement>("provider-kind");
  const ssh = provider.ssh;
  if (ssh) {
    byId<HTMLInputElement>("ssh-name").value = scrubPlaceholderAliases(provider.title);
    byId<HTMLSelectElement>("ssh-mode").value =
      ssh.mode === "managed" && ssh.startOllama ? "start" : ssh.mode;
    byId<HTMLInputElement>("ssh-local").value = String(ssh.localPort ?? "");
    if (ssh.mode === "managed") {
      byId<HTMLInputElement>("ssh-host").value = ssh.user
        ? `${ssh.user}@${ssh.host}`
        : ssh.host;
      byId<HTMLInputElement>("ssh-port").value = String(ssh.sshPort ?? "");
      byId<HTMLInputElement>("ssh-remote").value = String(ssh.remotePort);
      byId<HTMLSelectElement>("ssh-port-mode").value = ssh.localPort
        ? "manual"
        : "auto";
    }
  }
  kind.value = ssh
    ? "ssh"
    : provider.apiBase && provider.provider === "openai"
      ? "openai-compatible"
      : provider.provider;
  kind.dispatchEvent(new Event("change"));
  const displayModels = providerModelNames(provider).map((name) =>
    name.replace(/,/g, " "),
  );
  editingModelIds = new Map(
    displayModels.map((name, index) => [name, provider.models[index]]),
  );
  byId<HTMLInputElement>("provider-models").value = ssh
    ? ""
    : displayModels.join(", ");
  renderModelOverrideRows(provider.modelOverrides);
  byId<HTMLInputElement>("provider-base").value = provider.apiBase ?? "";
  const key = byId<HTMLInputElement>("provider-key");
  key.value = "";
  key.placeholder = provider.hasKey
    ? "Leave blank to keep current key"
    : "sk-...";
  byId<HTMLInputElement>("provider-clear-key").checked = false;
  byId("provider-clear-key-label").hidden = !provider.hasKey;
  byId("provider-add-summary").textContent = `Edit ${scrubPlaceholderAliases(provider.title)}`;
  byId<HTMLDetailsElement>("provider-add").open = true;
  byId("provider-add").scrollIntoView({ block: "nearest" });
}

async function renderProviders(duplicateCleanupDone = false) {
  const info = await desktop.settings();
  if (!duplicateCleanupDone && info.duplicateLocalProviderIds?.length) {
    let removed = false;
    for (const id of info.duplicateLocalProviderIds) {
      const result = await desktop.removeProvider(id).catch(() => null);
      removed = removed || Boolean(result?.removed);
    }
    if (removed) return renderProviders(true);
  }
  const sshHosts = await desktop.sshHosts().catch(() => null);
  if (sshHosts) {
    const stale = info.providers.filter((provider) => {
      const legacy =
        provider.models.some(isPlaceholderModelAlias) ||
        /\bfleet[-_ ]?[a-z0-9]+\b/i.test(provider.title);
      const replaced =
        legacy &&
        info.providers.some(
          (other) =>
            other !== provider &&
            other.origin === provider.origin &&
            other.originName === provider.originName &&
            other.apiBase === provider.apiBase &&
            other.models.length &&
            !other.models.some(isPlaceholderModelAlias),
        );
      const endpointMatches = (host: (typeof sshHosts)[number]) =>
        [host.inferenceUrl, host.ollamaUrl].some(
          (url) =>
            url &&
            (url.replace(/\/+$/, "") ===
              provider.apiBase?.replace(/\/+$/, "") ||
              url.replace(/\/+$/, "") ===
                provider.apiBase?.replace(/\/v1\/?$/, "")),
        );
      return (
        replaced ||
        (provider.origin === "ssh" &&
          !sshHosts.some(
            (host) =>
              host.connected &&
              (host.host === provider.originName || endpointMatches(host)) &&
              (!host.inferenceUrl && !host.ollamaUrl || endpointMatches(host)),
          ))
      );
    });
    if (stale.length) {
      for (const provider of stale) await desktop.removeProvider(provider.id);
      return renderProviders();
    }
  }
  const devices = new Map<string, typeof info.providers>();
  for (const provider of info.providers) {
    if (provider.origin !== "ssh") continue;
    const device = provider.originName || "SSH";
    devices.set(device, [...(devices.get(device) ?? []), provider]);
  }
  const deviceCards = [...devices.entries()].map(([device, models]) => {
    const machine = sshHosts?.find((host) => {
      const endpoint = (url?: string) =>
        url?.replace(/\/v1\/?$/, "").replace(/\/+$/, "");
      return (
        host.host === device ||
        host.displayName === device ||
        [host.inferenceUrl, host.ollamaUrl].some(
          (url) =>
            url &&
            models.some((model) => endpoint(url) === endpoint(model.apiBase)),
        )
      );
    });
    const connected = Boolean(machine?.connected);
    const deviceLabel = machine?.displayName ?? deviceDisplayName(device);
    const row = element("div", `provider ssh-server pc-row ${connected ? "connected" : "disconnected"}`);
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", `PC ${deviceLabel}, SSH ${connected ? "connected" : "disconnected, no models"}`);
    row.title = row.getAttribute("aria-label") ?? "";
    row.dataset.deviceTone = connected ? "connected" : "disconnected";
    const text = element("div", "provider-text");
    text.append(
      element("span", "provider-name", deviceLabel),
      element(
        "span",
        "muted server-subline",
        connected
          ? `SSH connected · ${models.reduce((n, m) => n + m.models.length, 0)} models`
          : "SSH disconnected · 0 models",
      ),
    );
    const status = element("span", "server-status");
    const dot = element("span", "dot");
    dot.style.background = connected ? "var(--success)" : "var(--faint)";
    status.append(
      dot,
      element("span", "", connected ? "Connected" : "Disconnected"),
    );
    const toggle = element(
      "button",
      "button secondary small",
      connected ? "Disconnect" : "Connect",
    );
    toggle.onclick = async () => {
      toggle.disabled = true;
      const subline = text.querySelector(".server-subline");
      if (subline) {
        subline.textContent = connected
          ? "SSH disconnecting"
          : "SSH connecting";
      }
      toggle.textContent = connected ? "Disconnecting" : "Connecting";
      const result = await toggleSshMachine(desktop, {
        host: machine?.host ?? device,
        label: deviceLabel,
        connected,
        user: machine?.user,
        sshPort: machine?.sshPort,
        provider: machine?.provider,
        remotePort: machine?.remotePort,
      }).catch((error) => {
        if (subline) {
          subline.textContent = scrubPlaceholderAliases(
            String((error as Error)?.message ?? error),
          );
        }
        toggle.disabled = false;
        toggle.textContent = connected ? "Disconnect" : "Connect";
        return null;
      });
      if (!result) return;
      if (result.approvalUrl) {
        if (subline) {
          subline.textContent = `Tailscale check approval needed for ${deviceLabel}: `;
          const link = element("a", "", result.approvalUrl);
          link.href = result.approvalUrl;
          link.target = "_blank";
          link.rel = "noreferrer";
          subline.append(link, " Approve it, then click Connect again.");
        }
        toggle.disabled = false;
        toggle.textContent = "Connect";
        return;
      }
      if (!result.connected) {
        for (const model of models) await desktop.removeProvider(model.id);
      }
      await renderProviders();
    };
    const remove = element("button", "button secondary small", "Remove");
    remove.onclick = async () => {
      for (const model of models) await desktop.removeProvider(model.id);
      await renderProviders();
    };
    toggle.setAttribute("aria-label", `${connected ? "Disconnect" : "Connect"} ${deviceLabel}`);
    toggle.title = toggle.getAttribute("aria-label") ?? "";
    row.append(pcIcon(), text, status, toggle, remove);
    return [
      row,
      ...(connected
        ? modelDisplayNames(
            models.flatMap((provider) =>
              provider.models.map((model) =>
                providerModelIdentity(provider, model, deviceLabel),
              ),
            ),
          ).map((name) => modelRowEl(name, deviceLabel))
        : []),
    ];
  }).flat();
  const list = byId("provider-list");
  const seenGroups = new Set<string>();
  list.replaceChildren(
    ...deviceCards,
    ...info.providers
      .filter((provider) => provider.origin !== "ssh")
      .flatMap((provider) => {
        const { ssh, sshStatus } = provider;
        const ownModels = providerModelNames(provider);
        const displayModels = ownModels.length
          ? ownModels
          : provider.local && info.localInference?.models?.length
            ? modelDisplayNames(
                info.localInference.models.map((model) => ({
                  ...info.localInference?.modelInfo?.[model],
                  id: model,
                  device: "This PC",
                  providerLabel:
                    providerLabels[info.localInference?.provider ?? ""] ??
                    info.localInference?.provider,
                })),
              )
            : ownModels;
        const row = element("div", ssh ? "provider ssh-server" : "provider");
        const text = element("div", "provider-text");
        text.append(
          element(
            "span",
            "provider-name",
            dedupeLocalTitle(
              provider.title &&
                !["OpenAI", "Custom provider"].includes(provider.title)
                ? provider.title
                : (providerLabels[
                    provider.apiBase && provider.provider === "openai"
                      ? "openai-compatible"
                      : provider.provider
                  ] ?? provider.title),
              providerLabels[provider.provider] ?? provider.provider,
            ),
          ),
          element("span", "muted", displayModels.join(", ")),
        );
        const key = element("span", "", "");
        const edit = element("button", "button secondary small", "Edit");
        edit.onclick = () => startEditProvider(provider);
        const test = element("button", "button secondary small", "Test");
        const remove = element("button", "button secondary small", "Remove");
        remove.onclick = async () => {
          // Removing deletes the stored key from the keychain (main).
          await desktop.removeProvider(provider.id);
          if (editingProvider?.id === provider.id) {
            resetProviderForm();
            byId<HTMLDetailsElement>("provider-add").open = false;
          }
          await renderProviders();
        };
        let host = providerLabels[provider.provider] ?? provider.provider;
        try {
          if (provider.apiBase) {
            host = new URL(provider.apiBase).host;
          }
        } catch {
          host = provider.apiBase ?? host;
        }
        const subline = text.lastElementChild as HTMLElement;
        subline.className = "muted server-subline";
        const effectiveHasKey =
          provider.hasKey ||
          Boolean(provider.local && info.localInference?.hasKey);
        subline.textContent =
          provider.provider === "ollama" || provider.provider === "llamarack"
            ? `${formatEndpointDisplay(provider.apiBase) || host} · ${displayModels.join(", ") || "autodetect models"}`
            : `${host} · ${displayModels.join(", ")} · ${
                provider.hasKey
                  ? info.canStoreKeys
                    ? "key in system keychain"
                    : "key this session only"
                  : "no key"
              }`;
        const status = element("span", "server-status");
        const dot = element("span", "dot");
        // Cloud rows are not probed until Test is pressed: no fake green.
        dot.style.background = "var(--faint)";
        key.textContent =
          provider.provider === "ollama" || provider.provider === "llamarack"
            ? "Checking…"
            : effectiveHasKey
              ? "Not tested"
              : "No key";
        status.append(dot, key);
        test.onclick = async () => {
          test.disabled = true;
          key.textContent = "Testing…";
          try {
            const result = await desktop.testProvider(provider.id);
            dot.style.background = result.ok
              ? "var(--success)"
              : "var(--error)";
            key.textContent = scrubPlaceholderAliases(result.detail);
          } catch (error) {
            dot.style.background = "var(--error)";
            key.textContent = scrubPlaceholderAliases(String(error));
          } finally {
            test.disabled = false;
          }
        };
        const kind =
          ssh || provider.origin === "ssh"
            ? "ssh"
            : provider.local
              ? "local"
              : modelLocation(
                  provider.provider,
                  provider.apiBase,
                  info.ollamaUrl,
                ).kind;
        if (ssh) {
          const port = sshStatus?.port ?? ssh.localPort;
          subline.textContent =
            ssh.mode === "existing"
              ? `Existing tunnel · 127.0.0.1:${port}`
              : `${ssh.startOllama ? "Start Ollama" : "Tunnel only"} · ${port ? `127.0.0.1:${port}` : "Automatic"} → ${deviceDisplayName(ssh.host)}:${ssh.remotePort}`;
          key.textContent = sshStatusDetail(sshStatus);
          status.setAttribute("role", "status");
          dot.style.background =
            sshStatus?.state === "connected"
              ? "var(--success)"
              : sshStatus?.state === "connecting"
                ? "var(--warning)"
                : sshStatus
                  ? "var(--error)"
                  : "var(--faint)";
          test.disabled = !sshStatus?.port || sshStatus.state === "connecting";
        } else if (provider.provider === "ollama") {
          void desktop.ollamaStatus(provider.apiBase).then((result) => {
            status.classList.toggle("off", result.models === null);
            dot.style.background =
              result.models === null ? "var(--error)" : "var(--success)";
            key.textContent =
              result.models === null
                ? "Offline"
                : `Connected · ${result.models.length} model${result.models.length === 1 ? "" : "s"}`;
          });
        } else if (provider.provider === "llamarack") {
          void desktop
            .testProvider(provider.id)
            .then((result) => {
              status.classList.toggle("off", !result.ok);
              dot.style.background = result.ok
                ? "var(--success)"
                : "var(--error)";
              key.textContent = scrubPlaceholderAliases(result.detail);
            })
            .catch((error) => {
              status.classList.add("off");
              dot.style.background = "var(--error)";
              key.textContent = scrubPlaceholderAliases(
                String((error as Error)?.message ?? error),
              );
            });
        }
        subline.title = subline.textContent ?? "";
        const isPc = Boolean(ssh);
        if (isPc) {
          row.className = `provider ssh-server pc-row ${sshStatus?.state === "connected" ? "connected" : sshStatus?.state === "offline" || sshStatus?.state === "failed" ? "offline" : "disconnected"}`;
          row.setAttribute("role", "group");
          row.setAttribute("aria-label", `PC ${scrubPlaceholderAliases(provider.title)}, SSH ${sshStatus?.state ?? "disconnected, no models"}`);
          row.title = row.getAttribute("aria-label") ?? "";
          row.append(pcIcon(), text);
        } else {
          row.classList.add("model-row");
          row.setAttribute("aria-label", `Model ${displayModels.join(", ") || "autodetect models"} on ${kind === "cloud" || kind === "remote" ? "Cloud" : "This PC"}`);
          row.title = row.getAttribute("aria-label") ?? "";
          row.append(modelIcon(), text);
        }
        if (!ssh) row.append(status);
        if (ssh) {
          const running = sshToggleLabel(sshStatus) === "Disconnect";
          const toggle = element(
            "button",
            "button secondary small",
            sshToggleLabel(sshStatus),
          );
          toggle.onclick = async () => {
            toggle.disabled = true;
            toggle.textContent = running ? "Disconnecting" : "Connecting";
            try {
              await desktop.setSshConnected(provider.id, !running);
            } catch (error) {
              status.textContent = scrubPlaceholderAliases(
                String((error as Error)?.message ?? error),
              );
              toggle.disabled = false;
              toggle.textContent = sshToggleLabel(sshStatus);
              return;
            }
            await renderProviders();
          };
          row.append(toggle);
        }
        row.append(test, edit, remove);
        if (ssh) row.append(status);
        const group = ssh ? "" : kind === "cloud" || kind === "remote" ? "cloud" : "local";
        if (group && !seenGroups.has(group)) {
          seenGroups.add(group);
          return [
            group === "cloud"
              ? pcRowEl("Cloud", "Hosted models", "cloud")
              : pcRowEl("This PC", "Local", "local"),
            row,
          ];
        }
        return [row];
      }),
  );
  const sshBox = byId("ssh-hosts");
  const unregisteredHosts = (sshHosts ?? [])
    .filter((host) => !devices.has(host.host))
    .sort(
      (a, b) =>
        Number(b.source === "saved") - Number(a.source === "saved") ||
        a.host.localeCompare(b.host),
    );
  sshBox.replaceChildren(
    ...(unregisteredHosts.length
      ? [
          element(
            "p",
            "hint",
            "SSH machines from your SSH config and saved machines. Disconnected machines publish no models. Connect tunnels the remote LlamaRack / llama.cpp inference server on loopback only. Add a machine with SSH machine above.",
          ),
          ...unregisteredHosts.flatMap((sshHost) => {
            const hostLabel =
              sshHost.displayName ?? deviceDisplayName(sshHost.host);
            const row = element("div", `provider ssh-server pc-row ${sshHost.connected ? "connected" : "disconnected"}`);
            row.setAttribute("role", "group");
            row.setAttribute("aria-label", `PC ${hostLabel}, SSH ${sshHost.connected ? "connected" : "disconnected, no models"}`);
            row.title = row.getAttribute("aria-label") ?? "";
            row.dataset.deviceTone = sshHost.connected ? "connected" : "disconnected";
            const label = element(
              "span",
              "",
              sshHost.connected
                ? `${hostLabel} · SSH connected · ${sshHost.models.length} models`
                : `${hostLabel} · SSH disconnected · 0 models`,
            );
            const toggle = element(
              "button",
              "button secondary small",
              sshHost.connected ? "Disconnect" : "Connect",
            );
            toggle.onclick = async () => {
              toggle.disabled = true;
              toggle.textContent = sshHost.connected
                ? "Disconnecting"
                : "Connecting";
              label.textContent = `${hostLabel} · SSH ${sshHost.connected ? "disconnecting" : "connecting"} · ${providerLabels[sshHost.provider ?? ""] ?? sshHost.provider ?? "model server"} port ${sshHost.remotePort ?? 8888}`;
              const result = await toggleSshMachine(desktop, {
                host: sshHost.host,
                label: hostLabel,
                connected: sshHost.connected,
                user: sshHost.user,
                sshPort: sshHost.sshPort,
                provider: sshHost.provider,
                remotePort: sshHost.remotePort,
              }).catch((error) => {
                label.textContent = `${hostLabel} · ${scrubPlaceholderAliases(String((error as Error)?.message ?? error))}`;
                toggle.disabled = false;
                toggle.textContent = sshHost.connected
                  ? "Disconnect"
                  : "Connect";
                return null;
              });
              if (!result) return;
              if (result.approvalUrl) {
                label.textContent = `Tailscale check approval needed for ${hostLabel}: `;
                const link = element("a", "", result.approvalUrl);
                link.href = result.approvalUrl;
                link.target = "_blank";
                link.rel = "noreferrer";
                label.append(link, " Approve it, then click Connect again.");
                toggle.disabled = false;
                toggle.textContent = "Connect";
                return;
              }
              await renderProviders();
            };
            toggle.setAttribute("aria-label", `${sshHost.connected ? "Disconnect" : "Connect"} ${hostLabel}`);
            toggle.title = toggle.getAttribute("aria-label") ?? "";
            row.append(pcIcon(), label, toggle);
            return [
              row,
              ...(sshHost.connected
                ? modelDisplayNames(
                    sshHost.models.map((name: string) => ({
                      ...sshHost.modelInfo?.[name],
                      id: name,
                      device: hostLabel,
                      providerLabel:
                        providerLabels[sshHost.provider ?? ""] ??
                        sshHost.provider,
                    })),
                  ).map((name) => modelRowEl(name, hostLabel))
                : []),
            ];
          }),
        ]
      : []),
  );
  const note = byId("config-note");
  note.hidden = info.canStoreKeys;
  note.classList.remove("note-info");
  note.replaceChildren();
  if (!info.canStoreKeys) {
    note.append(
      element(
        "span",
        "",
        "No system keychain is available, so persistence is disabled: " +
          "keys are kept for this session only, or supplied via " +
          "environment variables. No plaintext fallback is written.",
      ),
    );
  }
  await renderPlaintextSecrets(info.canStoreKeys);
  // Providers persist in app settings, the source of truth.
  byId<HTMLDetailsElement>("provider-add").hidden = false;
  existingLegacyOllama =
    info.providers.some((provider) => provider.provider === "ollama") ||
    Boolean(info.ollamaUrl) ||
    byId<HTMLSelectElement>("provider-kind").value === "ollama";
  syncLegacyOllamaUi(existingLegacyOllama);
  const addServer = byId<HTMLButtonElement>("server-add");
  addServer.disabled = false;
  addServer.title = "";
  const addSsh = byId<HTMLButtonElement>("server-ssh");
  addSsh.disabled = false;
  addSsh.title = "SSH servers are stored in app settings";
  return info;
}

/**
 * Legacy plaintext secrets (.env), listed per
 * item with hasKey only. Migration is explicit per item and never
 * automatic; declining leaves the item listed with this warning.
 */
async function renderPlaintextSecrets(canStoreKeys: boolean) {
  const box = byId("plaintext-secrets");
  let items: PlaintextSecretInfo[] = [];
  try {
    items = await desktop.listPlaintextSecrets();
  } catch {
    items = [];
  }
  box.hidden = items.length === 0;
  box.replaceChildren();
  if (!items.length) {
    return;
  }
  box.append(
    element("span", "note-title", "Plaintext API keys found"),
    element(
      "span",
      "note-body",
      canStoreKeys
        ? "Migrate each one into the system keychain; app settings keep " +
            "only a secret reference and the plaintext will be removed. " +
            "Nothing is migrated automatically."
        : "OS encryption is unavailable, so migration is disabled and " +
            "the keys stay where they are. Unlock or enable your system " +
            "keychain (GNOME Keyring or KWallet), restart Continue, and " +
            "migrate from here. No plaintext fallback is written.",
    ),
  );
  const status = element("span", "error-text");
  status.hidden = true;
  for (const item of items) {
    const row = element("div", "provider");
    const text = element("div", "provider-text");
    const name = element("span", "provider-name", item.label);
    name.title = item.label;
    const ref = element(
      "span",
      "muted",
      item.secretRef + (item.replacesExisting ? " (replaces stored key)" : ""),
    );
    ref.title = ref.textContent ?? "";
    text.append(name, ref);
    const migrate = element(
      "button",
      "button secondary small",
      "Migrate to keychain",
    );
    migrate.disabled = !canStoreKeys;
    if (!canStoreKeys) {
      migrate.title = "OS encryption is unavailable";
    }
    migrate.onclick = async () => {
      migrate.disabled = true;
      migrate.textContent = "Migrating...";
      status.hidden = true;
      try {
        const result = await desktop.migratePlaintextSecret(item.id);
        if (result.ok) {
          await renderProviders();
          return;
        }
        // One clear message, reused on retry, never stacked.
        status.textContent = result.message;
        status.hidden = false;
      } catch {
        status.textContent =
          "Migration failed unexpectedly; the key was left where it " +
          "is. Retrying is safe.";
        status.hidden = false;
      }
      migrate.disabled = !canStoreKeys;
      migrate.textContent = "Migrate to keychain";
    };
    row.append(text, migrate);
    box.append(row);
  }
  box.append(status);
}

async function openSettings(
  button = settingsButtons.find((item) => item.dataset.section === "models")!,
  fromChat = false,
) {
  if (settings.hidden) {
    settingsOpener =
      !fromChat &&
      document.hasFocus() &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setOverlay(settings);
  }
  // Chat-dependent controls are dead without an open folder; say so
  // instead of silently dropping the change.
  const chatReady = Boolean(modelState);
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "#settings-nav [data-config-tab]",
  )) {
    button.disabled = !activeProjectId;
    button.title = activeProjectId
      ? ""
      : "Open a folder to configure this feature";
  }
  for (const select of document.querySelectorAll<HTMLSelectElement>(
    ".task-models select, #config-profile",
  )) {
    select.disabled = !chatReady;
    select.title = chatReady ? "" : "Open a folder to choose models";
  }
  byId<HTMLButtonElement>("auto-compact").disabled = !chatReady;
  byId<HTMLInputElement>("compact-threshold").disabled = !chatReady;
  showSettingsSection(button, fromChat);
  if (!fromChat) {
    desktop.sendToChat("desktop/focusSettings", "navigation");
    button.focus();
  }
  renderSettingsState();
  const info = await renderProviders();
  if (info.ollamaUrl) {
    byId<HTMLInputElement>("ollama-url").value = info.ollamaUrl;
  }
  byId("ollama-result").replaceChildren();
  byId("settings-config-path").textContent = info.configPath;
  renderSavedLine();
}

function renderSavedLine() {
  const configPath = byId("settings-config-path").textContent!;
  byId("settings-saved").dataset.state = modelState?.save ?? "saved";
  byId("settings-saved-text").textContent = savedLine(
    modelState?.save,
    configPath,
  );
}

function showOllamaResult(result: { url: string; models: string[] | null }) {
  const box = byId("ollama-result");
  box.className = `result ${result.models ? "ok" : "off"}`;
  box.textContent = result.models
    ? `Reached ${result.url}: ${result.models.length} model${result.models.length === 1 ? "" : "s"} (${modelDisplayNames(result.models.slice(0, 4).map((id) => ({ id }))).join(", ")}${result.models.length > 4 ? ", ..." : ""})`
    : `Nothing answers at ${result.url}.`;
}

const ollamaParallelGate = new OllamaParallelLoadGate();
const ollamaParallelSaveGate = new OllamaParallelSaveGate();
let ollamaParallelWired = false;
let ollamaParallelDirty = false;
let ollamaParallelLoadedScope: string | null = null;

function ollamaParallelScope() {
  return byId<HTMLInputElement>("ollama-parallel-scope").value.trim() || "local";
}

function readOllamaParallelSettings() {
  return validateOllamaParallelSettings({
    scope: ollamaParallelScope(),
    parallelSlots: Number(byId<HTMLInputElement>("ollama-parallel-slots").value),
    maxLoadedModels: Number(byId<HTMLInputElement>("ollama-max-loaded").value),
    contextWarningTokens: Number(byId<HTMLInputElement>("ollama-ctx-warning").value),
  });
}

function setOllamaParallelSaving(saving: boolean) {
  for (const id of [
    "ollama-parallel-scope",
    "ollama-parallel-slots",
    "ollama-max-loaded",
    "ollama-ctx-warning",
  ]) {
    byId<HTMLInputElement>(id).disabled = saving;
  }
  const button = byId<HTMLButtonElement>("ollama-parallel-save");
  button.disabled = saving;
  button.textContent = saving ? "Saving..." : "Save, Manual Restart Required";
}

function wireOllamaParallel() {
  if (ollamaParallelWired) return;
  const form = byId<HTMLFormElement>("ollama-parallel-form");
  const scope = byId<HTMLInputElement>("ollama-parallel-scope");
  const inputs = ["ollama-parallel-slots", "ollama-max-loaded", "ollama-ctx-warning"]
    .map((id) => byId<HTMLInputElement>(id));
  byId<HTMLButtonElement>("ollama-parallel-save");
  byId("ollama-parallel-status");
  form.onsubmit = async (event) => {
    event.preventDefault();
    await saveOllamaParallel();
  };
  for (const input of inputs) {
    input.oninput = () => { ollamaParallelDirty = true; };
  }
  scope.onchange = () => {
    if (ollamaParallelSaveGate.saving) return;
    if (ollamaParallelDirty && ollamaParallelLoadedScope &&
        ollamaParallelScope() !== ollamaParallelLoadedScope) {
      const box = byId("ollama-parallel-status");
      box.className = "result off";
      box.textContent =
        `Unsaved Ollama parallel edits for ${ollamaParallelLoadedScope}. ` +
        "Save them or restore that scope before loading another scope.";
      return;
    }
    void loadOllamaParallel();
  };
  ollamaParallelWired = true;
}

async function loadOllamaParallel() {
  if (ollamaParallelDirty || ollamaParallelSaveGate.saving) return;
  const scope = ollamaParallelScope();
  const token = ollamaParallelGate.begin(scope);
  const box = byId("ollama-parallel-status");
  try {
    const result = await desktop.ollamaParallel(scope);
    if (!ollamaParallelResultMatches(result, scope)) {
      throw new Error(`backend returned scope ${result.scope}`);
    }
    if (!ollamaParallelGate.current(token, scope, ollamaParallelScope(), ollamaParallelDirty)) return;
    byId<HTMLInputElement>("ollama-parallel-slots").value = String(result.settings.parallelSlots);
    byId<HTMLInputElement>("ollama-max-loaded").value = String(result.settings.maxLoadedModels);
    byId<HTMLInputElement>("ollama-ctx-warning").value = String(result.settings.contextWarningTokens);
    ollamaParallelLoadedScope = scope;
    ollamaParallelDirty = false;
    box.className = `result ${result.health?.ok ? "ok" : "off"}`;
    box.textContent = ollamaParallelLoadStatus(result);
  } catch (error) {
    if (!ollamaParallelGate.current(token, scope, ollamaParallelScope(), ollamaParallelDirty)) return;
    box.className = "result off";
    box.textContent = ollamaParallelErrorStatus("load", scope, error);
  }
}

async function saveOllamaParallel() {
  const box = byId("ollama-parallel-status");
  let settings;
  try {
    settings = readOllamaParallelSettings();
  } catch (error) {
    box.className = "result off";
    box.textContent = ollamaParallelErrorStatus("save", ollamaParallelScope(), error);
    return;
  }
  const token = ollamaParallelSaveGate.begin(settings);
  if (token === null) {
    box.className = "result off";
    box.textContent = "Ollama parallel settings are already saving. Ollama was not restarted.";
    return;
  }
  setOllamaParallelSaving(true);
  let finished = false;
  try {
    const result = await desktop.saveOllamaParallel(settings);
    if (!ollamaParallelResultMatches(result, settings.scope)) {
      throw new Error(`backend returned scope ${result.scope}`);
    }
    const unchanged = ollamaParallelSaveGate.finish(token, readOllamaParallelSettings());
    finished = true;
    ollamaParallelLoadedScope = settings.scope;
    ollamaParallelDirty = !unchanged;
    box.className = `result ${result.health?.ok ? "ok" : "off"}`;
    box.textContent = ollamaParallelSaveStatus(result) +
      (unchanged ? "" : " Newer edits are unsaved.");
    try {
      await refreshWelcomeModels();
    } catch (error) {
      box.className = "result off";
      box.textContent += ` Status refresh failed: ${String((error as Error)?.message ?? error).replace(/^(Error:\s*)+/, "")}.`;
    }
  } catch (error) {
    ollamaParallelDirty = true;
    box.className = "result off";
    box.textContent = ollamaParallelErrorStatus("save", settings.scope, error);
  } finally {
    if (!finished) {
      try { ollamaParallelSaveGate.finish(token, readOllamaParallelSettings()); }
      catch { ollamaParallelSaveGate.finish(token, settings); }
    }
    setOllamaParallelSaving(false);
  }
}

function wireSettings() {
  const legacyToggle = byId<HTMLInputElement>("legacy-ollama-enabled");
  legacyToggle.checked = legacyOllamaEnabled();
  legacyToggle.onchange = () => {
    try {
      localStorage.setItem(LEGACY_OLLAMA_STORAGE_KEY, String(legacyToggle.checked));
    } catch {}
    if (!legacyToggle.checked && !existingLegacyOllama) {
      const kindSelect = byId<HTMLSelectElement>("provider-kind");
      if (kindSelect.value === "ollama") {
        kindSelect.value = "llamarack";
        kindSelect.dispatchEvent(new Event("change"));
      }
      const modeSelect = byId<HTMLSelectElement>("ssh-mode");
      if (modeSelect.value === "start") modeSelect.value = "managed";
    }
    syncLegacyOllamaUi(existingLegacyOllama);
  };
  syncLegacyOllamaUi(existingLegacyOllama);
  desktop.onSshStatus(() => {
    void syncSshApprovalNotices();
    if (!byId("settings").hidden) void renderProviders();
  });
  const urlInput = byId<HTMLInputElement>("ollama-url");
  byId("ollama-test").onclick = async () =>
    showOllamaResult(await desktop.ollamaStatus(urlInput.value));
  byId<HTMLFormElement>("ollama-form").onsubmit = async (event) => {
    event.preventDefault();
    const result = await desktop.ollamaStatus(urlInput.value);
    showOllamaResult(result);
    try {
      await desktop.setOllama(urlInput.value);
    } catch (error) {
      byId("ollama-result").className = "result off";
      byId("ollama-result").textContent = String(error);
      return;
    }
    await refreshWelcomeModels();
    await renderProviders();
  };
  const kind = byId<HTMLSelectElement>("provider-kind");
  const base = byId<HTMLInputElement>("provider-base");
  const models = byId<HTMLInputElement>("provider-models");
  const form = byId<HTMLFormElement>("provider-form");
  const fields = byId<HTMLFieldSetElement>("ssh-fields");
  const managed = byId<HTMLFieldSetElement>("ssh-managed");
  const mode = byId<HTMLSelectElement>("ssh-mode");
  const portMode = byId<HTMLSelectElement>("ssh-port-mode");
  const local = byId<HTMLInputElement>("ssh-local");
  const remote = byId<HTMLInputElement>("ssh-remote");
  const host = byId<HTMLInputElement>("ssh-host");
  const sshPort = byId<HTMLInputElement>("ssh-port");
  const saveOnly = byId<HTMLButtonElement>("ssh-save");
  const buttons = form.querySelectorAll<HTMLButtonElement>("[data-connection]");
  const syncSsh = () => {
    const existing = mode.value === "existing";
    const start = mode.value === "start";
    const auto = !existing && portMode.value === "auto";
    managed.disabled = managed.hidden = existing;
    byId("ssh-auth").hidden = existing;
    local.disabled = byId("ssh-local-label").hidden = auto;
    saveOnly.hidden = existing || fields.disabled;
    byId<HTMLInputElement>("ssh-name").placeholder = existing
      ? "Defaults to local port"
      : "Defaults to SSH host";
    if (!fields.disabled) {
      byId("provider-submit").textContent = start
        ? "Save & start Ollama (legacy)"
        : "Save & connect";
    }
    const localRoute = auto
      ? "Automatic · free local port"
      : `127.0.0.1:${local.value || "port"}`;
    const conflict = !auto && local.valueAsNumber === 11434;
    local.setCustomValidity(
      conflict ? "Port 11434 is reserved for local Ollama." : "",
    );
    byId("ssh-route").textContent = conflict
      ? "Port 11434 is reserved for local Ollama. Choose another port."
      : existing
        ? `${localRoute} · Start and stop this tunnel yourself.`
        : `${localRoute} → ${host.value.trim() || "SSH host"}:${remote.value || "port"}` +
          (start
            ? " · Legacy explicit: runs ollama serve on the remote machine for this SSH session."
            : "");
  };
  fields.oninput = syncSsh;
  saveOnly.onclick = () => form.requestSubmit();
  const readSsh = (): SshConnection => {
    if (mode.value === "existing")
      return { mode: "existing", localPort: local.valueAsNumber };
    const target = host.value.trim();
    const at = target.indexOf("@");
    return {
      mode: "managed",
      host: target.slice(at + 1),
      user: at < 0 ? undefined : target.slice(0, at),
      sshPort: sshPort.value ? sshPort.valueAsNumber : undefined,
      remotePort: remote.valueAsNumber,
      localPort: local.disabled ? undefined : local.valueAsNumber,
      autoConnect: false,
      provider: mode.value === "start" ? "ollama" : "llamarack",
      startOllama: mode.value === "start",
    };
  };
  const syncKind = () => {
    const ssh = kind.value === "ssh";
    const localServer =
      kind.value === "ollama" || kind.value === "llamarack" || ssh;
    const connection = ssh ? "ssh" : localServer ? "local" : "cloud";
    for (const button of buttons) {
      const selected = button.dataset.connection === connection;
      button.setAttribute("aria-pressed", String(selected));
      button.disabled = Boolean(editingProvider) && !selected;
    }
    byId("provider-kind-label").hidden = ssh;
    byId("provider-key-label").hidden = byId("provider-base-label").hidden =
      ssh;
    byId("provider-models-label").hidden = ssh;
    if (ssh) models.value = "";
    fields.disabled = fields.hidden = !ssh;
    syncSsh();
    if (!ssh)
      byId("provider-submit").textContent = editingProvider
        ? "Save changes"
        : "Connect";
    models.placeholder =
      modelPlaceholders[kind.value] ?? modelPlaceholders["openai-compatible"];
    base.required =
      kind.value === "ollama" || kind.value === "openai-compatible";
    base.placeholder =
      kind.value === "llamarack"
        ? "Leave empty for the backend local LlamaRack / llama.cpp server"
        : kind.value === "ollama"
          ? "Backend-reachable Ollama endpoint, e.g. http://host:11434"
          : "https://api.example.com/v1";
    byId<HTMLInputElement>("provider-key").placeholder =
      kind.value === "llamarack"
        ? "Leave blank to use the backend secret if configured"
        : "sk-...";
    byId("provider-base-label").querySelector(".muted")!.textContent =
      kind.value === "llamarack"
        ? "optional, backend local server if empty"
        : base.required
          ? "required"
          : "optional";
    byId("provider-models-label").querySelector(".muted")!.textContent =
      localServer ? "optional, comma separated" : "comma separated";
    syncLegacyOllamaUi(kind.value === "ollama");
  };
  for (const button of buttons) {
    const connection = button.dataset.connection as keyof typeof modelIcons;
    button.insertAdjacentHTML("afterbegin", modelIcons[connection]);
    button.onclick = () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      kind.value =
        connection === "local"
          ? "llamarack"
          : connection === "ssh"
            ? "ssh"
            : "openai";
      base.value =
        models.value =
        byId<HTMLInputElement>("provider-key").value =
          "";
      byId("provider-error").textContent = "";
      clearModelOverrideRows();
      renderModelOverrideRows();
      syncKind();
    };
  }
  kind.onchange = syncKind;
  models.oninput = () => renderModelOverrideRows();
  resetProviderForm();
  byId("provider-cancel-edit").onclick = () => {
    resetProviderForm();
    byId<HTMLDetailsElement>("provider-add").open = false;
  };
  byId<HTMLInputElement>("provider-clear-key").onchange = (event) => {
    const clear = (event.target as HTMLInputElement).checked;
    const keyInput = byId<HTMLInputElement>("provider-key");
    keyInput.disabled = clear;
    if (clear) keyInput.value = "";
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const error = byId("provider-error");
    error.textContent = "";
    let saveResult: { warning?: string } = {};
    try {
      const ssh = kind.value === "ssh" ? readSsh() : undefined;
      saveResult = await desktop.saveProvider({
        ...(editingProvider ? { id: editingProvider.id } : {}),
        provider: ssh
          ? (ssh.mode === "managed" ? (ssh.provider ?? "llamarack") : "llamarack")
          : kind.value === "openai-compatible"
            ? "openai"
            : kind.value,
        title: ssh
          ? byId<HTMLInputElement>("ssh-name").value.trim() ||
            (ssh.mode === "managed" ? ssh.host : `Tunnel ${ssh.localPort}`)
          : (editingProvider?.title ?? providerLabels[kind.value]),
        ssh,
        connect: event.submitter !== null,
        models: ssh
          ? []
          : models.value
              .split(",")
              .map((m: string) => editingModelIds.get(m.trim()) ?? m.trim()),
        modelInfo: editingProvider?.modelInfo,
        modelOverrides: readModelOverrides() ?? {},
        apiKey: ssh ? undefined : byId<HTMLInputElement>("provider-key").value,
        apiBase: ssh ? undefined : base.value,
        clearKey: byId<HTMLInputElement>("provider-clear-key").checked,
      });
    } catch (e) {
      error.textContent = String(e).replace(
        /^Error: (Error invoking remote method '[^']+': )?(Error: )?/,
        "",
      );
      return;
    }
    resetProviderForm();
    byId<HTMLDetailsElement>("provider-add").open = false;
    await renderProviders();
    if (saveResult.warning) {
      error.textContent = saveResult.warning;
    }
  };
}

interface Command {
  label: string;
  hint?: string;
  disabled?: boolean;
  run: () => unknown;
}

let paletteCommands: Command[] = [];
let paletteIndex = 0;
let paletteMode: "commands" | "files" | "search" = "commands";
let quickOpenFiles: string[] = [];
let workspaceSearchResults: WorkspaceSearchResult[] = [];
let workspaceSearchStatus = "Enter a search term";
let workspaceSearchRequest = 0;
let workspaceSearchTimer: ReturnType<typeof setTimeout> | undefined;

function resetWorkspaceSearch() {
  workspaceSearchRequest++;
  if (workspaceSearchTimer) clearTimeout(workspaceSearchTimer);
  workspaceSearchTimer = undefined;
}

let gitState: GitState | undefined;
let gitDiff: GitResult["diff"];
let gitCommitText: string | undefined;
let gitBusy = false;
let gitMessage = "";
let gitVisible = false;
let gitShowManagedPlans = false;
let gitModels:
  | { original: monaco.editor.ITextModel; modified: monaco.editor.ITextModel }
  | undefined;
let gitRefreshTimer: ReturnType<typeof setTimeout> | undefined;

function renderGit() {
  const badge = byId("git-badge");
  const count = gitBadgeCount(gitState, gitShowManagedPlans);
  badge.hidden = count === 0;
  badge.textContent = String(count);
  badge.parentElement?.parentElement?.setAttribute(
    "aria-label",
    count ? `Source Control, ${count} changes` : "Source Control",
  );
  if (gitState?.isRepo) {
    const branch = byId("branch");
    branch.hidden = false;
    branch.textContent = gitState.detached
      ? `HEAD ${gitState.head ?? ""}`.trim()
      : gitState.branch;
    branch.title = "Open source control";
  }
  renderGitPanel(
    byId("git-panel"),
    gitState,
    gitDiff,
    gitCommitText,
    gitBusy,
    gitMessage,
    {
      action: runGitAction,
      openDiff: openGitDiff,
      closeDiff: closeGitDiff,
      refresh: refreshGit,
      showManagedPlans: gitShowManagedPlans,
      onToggleManagedPlans: (show) => {
        gitShowManagedPlans = show;
        renderGit();
      },
      deleteManagedPlan,
    },
  );
  syncChatBounds();
}

async function refreshGit() {
  if (!activeProjectId || gitBusy) return;
  const projectId = activeProjectId;
  gitBusy = true;
  renderGit();
  try {
    const result = await desktop.git({ action: "state" });
    if (projectId !== activeProjectId) return;
    gitState = result.state;
    gitMessage = result.ok ? "" : (result.message ?? "");
  } catch (error) {
    if (projectId !== activeProjectId) return;
    gitMessage = error instanceof Error ? error.message : String(error);
  } finally {
    if (projectId === activeProjectId) {
      gitBusy = false;
      renderGit();
    }
  }
}

function scheduleGitRefresh() {
  clearTimeout(gitRefreshTimer);
  gitRefreshTimer = setTimeout(() => void refreshGit(), 400);
}

async function runGitAction(request: GitRequest) {
  if (gitBusy) return;
  gitBusy = true;
  gitMessage = "Running git...";
  renderGit();
  try {
    const result = await desktop.git(request);
    if (result.state) gitState = result.state;
    if (result.commitDiff) gitCommitText = result.commitDiff.text;
    gitMessage = result.ok
      ? (result.message ?? "")
      : (result.message ?? "git command failed");
    if (result.ok && gitDiff && request.action !== "commitDiff") {
      const refreshed = await desktop.git({
        action: "diff",
        path: gitDiff.path,
        staged: gitDiff.staged,
      });
      gitDiff = refreshedGitDiff(gitDiff, refreshed);
      if (refreshed.ok) {
        if (gitDiff) showGitDiffModels();
        else closeGitDiff();
      } else {
        gitMessage =
          refreshed.message ??
          "Could not refresh the diff; showing the previous version.";
      }
    }
  } catch (error) {
    gitMessage = error instanceof Error ? error.message : String(error);
  } finally {
    gitBusy = false;
    renderGit();
  }
}

function showGitDiffModels() {
  if (!gitDiff) return;
  if (!diffEditor) {
    diffEditor = monaco.editor.createDiffEditor(diffHost, {
      ...editorOptions,
      readOnly: true,
      ignoreTrimWhitespace: false,
      renderSideBySide: diffHost.clientWidth > 900,
    });
  }
  gitModels?.original.dispose();
  gitModels?.modified.dispose();
  const language = languageFor(gitDiff.path);
  gitModels = {
    original: monaco.editor.createModel(gitDiff.original, language),
    modified: monaco.editor.createModel(gitDiff.modified, language),
  };
  editorGroupHost.hidden = true;
  reviewBar.hidden = true;
  diffHost.hidden = false;
  diffEditor.setModel(gitModels);
  diffEditor.layout();
}

async function openGitDiff(file: GitFileChange, staged: boolean) {
  if (gitBusy) return;
  gitBusy = true;
  renderGit();
  try {
    const result = await desktop.git({
      action: "diff",
      path: file.path,
      staged,
    });
    gitDiff = result.diff;
    gitMessage = result.ok ? "" : (result.message ?? "");
    showGitDiffModels();
  } finally {
    gitBusy = false;
    renderGit();
  }
}

function closeGitDiff() {
  gitDiff = undefined;
  gitModels?.original.dispose();
  gitModels?.modified.dispose();
  gitModels = undefined;
  renderReview(review);
  renderGit();
}

type SidebarPanel = "explorer" | "git";
let sidebarPanel: SidebarPanel | null = "explorer";

function setSidebarPanel(next: SidebarPanel | null) {
  sidebarPanel = next;
  gitVisible = next === "git";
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
  if (gitVisible) void refreshGit();
  renderGit();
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
    focusTerminal();
  } else if (next === "logs") {
    void refreshLogs(true);
  } else if (next === "problems") {
    renderProblems();
  } else if (next === "plan-execution") {
    void refreshManagedPlans(true);
  }
}

function togglePanel(tab: PanelTab) {
  showPanel(openPanel === tab ? null : tab);
}

function showLogs() {
  closeOverlays();
  showPanel("logs");
}

let logsRawText = "";
let logsClearedText: string | null = null;
let logsPaused = false;
let logsFiltered: LogEntry[] = [];

function visibleLogText(): string {
  if (logsClearedText === null) return logsRawText;
  return logsRawText.startsWith(logsClearedText)
    ? logsRawText.slice(logsClearedText.length)
    : logsRawText;
}

function renderLogs(scrollToEnd = false) {
  const output = byId<HTMLDivElement>("logs-output");
  const atEnd =
    scrollToEnd ||
    output.scrollTop + output.clientHeight >= output.scrollHeight - 40;
  const entries = parseLogEntries(visibleLogText());
  const sourceSelect = byId<HTMLSelectElement>("logs-source");
  const sources = logSources(entries);
  const sourceKey = sources.join("\n");
  if (sourceSelect.dataset.sources !== sourceKey) {
    const selected = sourceSelect.value || "all";
    sourceSelect.dataset.sources = sourceKey;
    sourceSelect.replaceChildren(
      ...["all", ...sources].map((source) => {
        const option = document.createElement("option");
        option.value = source;
        option.textContent = source === "all" ? "All sources" : source;
        return option;
      }),
    );
    sourceSelect.value = sources.includes(selected) ? selected : "all";
  }
  logsFiltered = filterLogEntries(entries, {
    query: byId<HTMLInputElement>("logs-search").value,
    severity: byId<HTMLSelectElement>("logs-severity").value as
      | LogSeverity
      | "all",
    source: sourceSelect.value,
  });
  const notes = [
    logsPaused ? "paused" : "",
    logsClearedText !== null ? "cleared entries hidden" : "",
  ].filter(Boolean);
  byId("logs-count").textContent =
    `${logsFiltered.length} of ${entries.length} entries` +
    (notes.length ? ` (${notes.join(", ")})` : "");
  if (!logsFiltered.length) {
    output.replaceChildren(
      element(
        "p",
        "muted logs-empty",
        entries.length
          ? "No log entries match the current filters."
          : "No log entries yet.",
      ),
    );
  } else {
    output.replaceChildren(
      ...logsFiltered.map((entry) => {
        const row = element("div", `log-row log-row-${entry.severity}`);
        const summary = element("span", "log-summary");
        summary.append(
          ...logSegments(entry.summary).map((segment) =>
            element("span", segment.className, segment.text),
          ),
        );
        row.append(
          element(
            "span",
            `log-severity log-severity-${entry.severity}`,
            entry.severity.toUpperCase(),
          ),
          element("span", "log-source-name", entry.source),
          summary,
        );
        if (entry.count > 1) {
          const badge = element("span", "log-count", `x${entry.count}`);
          badge.title = `Repeated ${entry.count} times`;
          badge.setAttribute(
            "aria-label",
            `Repeated ${entry.count} times`,
          );
          row.append(badge);
        }
        if (entry.detail || entry.raw.trim().startsWith("{")) {
          const details = element("details", "log-raw");
          details.append(
            element("summary", "", "Raw"),
            element("pre", "", entry.raw),
          );
          row.append(details);
        }
        return row;
      }),
    );
  }
  if (atEnd) output.scrollTop = output.scrollHeight;
}

async function refreshLogs(scrollToEnd = false) {
  if (logsPaused) {
    renderLogs(scrollToEnd);
    return;
  }
  const text = (await desktop.readLogs()) || "";
  const changed = text !== logsRawText;
  logsRawText = text;
  if (changed || scrollToEnd) renderLogs(scrollToEnd);
}

function saveFilteredLogs() {
  if (!logsFiltered.length) {
    noticeGentle("No filtered log entries to save.");
    return;
  }
  const url = URL.createObjectURL(
    new Blob([formatLogEntries(logsFiltered)], { type: "text/plain" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "akho-logs-filtered.txt";
  link.click();
  URL.revokeObjectURL(url);
}

let planPanelState: PlanPanelState | undefined;
let lastPlanMarkdownPath: string | undefined;
let managedPlanPaths: string[] = [];
let managedPlansProjectId: string | null | undefined;
let managedPlansLoading = false;

async function closeDeletedPlanTab(path: string) {
  const relative = managedPlanRelativePath(path);
  if (!relative) return;
  const tab = openTabForPath(relative);
  if (!tab?.planPreview) return;
  try {
    await desktop.read(relative);
  } catch {
    await closeTabEverywhere(tab);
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
      void deleteManagedPlan(remove.dataset.planDelete ?? "");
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

let runtimeProblems: ProblemDiagnostic[] = [];
let selectedProblemDetail = "";

function ingestProblem(problem: ProblemDiagnostic) {
  if (
    /ResizeObserver loop|unknown workspace/i.test(
      `${problem.message} ${problem.detail ?? ""}`,
    )
  ) {
    return;
  }
  const matched =
    problem.source === "Tool" || problem.source === "Console"
      ? matchProblemsInText(problem.detail || problem.message)
      : [];
  let next = runtimeProblems;
  for (const item of matched) next = addProblem(next, item);
  next = addProblem(next, problem);
  if (next !== runtimeProblems) {
    runtimeProblems = next;
    updateProblemsBadge();
    if (openPanel === "problems") renderProblems();
  }
}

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

function allProblems(): ProblemDiagnostic[] {
  const rank = (severity: ProblemDiagnostic["severity"]) =>
    severity === "error" ? 0 : severity === "warning" ? 1 : 2;
  return [...markerProblems(), ...runtimeProblems].sort(
    (a, b) => rank(a.severity) - rank(b.severity) || (b.at ?? 0) - (a.at ?? 0),
  );
}

function updateProblemsBadge() {
  const badge = document.getElementById("problems-badge");
  if (!badge) return;
  const count = problemCounts(allProblems()).actionable;
  badge.textContent = count ? String(count) : "";
  badge.hidden = count === 0;
  const tab = document.querySelector('[data-panel="problems"]');
  tab?.setAttribute(
    "aria-label",
    count ? `Problems, ${count} problems` : "Problems, no problems",
  );
}

function renderProblems() {
  const list = byId("problems-list");
  const summary = byId("problems-summary");
  const detail = byId("problems-detail");
  const problems = allProblems();
  const { errors, warnings, info, actionable } = problemCounts(problems);
  summary.textContent = actionable
    ? `${actionable} problems, ${errors} errors, ${warnings} warnings${info ? `, ${info} info` : ""}`
    : info
      ? `No problems detected, ${info} info`
      : "No problems detected";
  detail.textContent = selectedProblemDetail;
  detail.hidden = !selectedProblemDetail;
  if (!problems.length) {
    list.replaceChildren(
      element(
        "div",
        "problems-empty",
        "No problems in open files, tools, console, CSP, or runtime.",
      ),
    );
    updateProblemsBadge();
    return;
  }
  const rows = problems.slice(0, 200).map((problem) => {
    const row = element("button", "problem-row");
    row.type = "button";
    row.dataset.source = problem.source;
    row.classList.add(`problem-${problem.severity}`);
    row.setAttribute(
      "aria-label",
      `${problem.severity} from ${problem.source}: ${problem.message}`,
    );
    row.append(
      element(
        "span",
        `problem-severity ${problem.severity}`,
        `${problem.severity === "error" ? "⛔" : problem.severity === "warning" ? "⚠" : "ℹ"} ${problem.severity}`,
      ),
      element("span", "problem-source", problem.source),
    );
    if (problem.file) {
      row.append(
        element("span", "problem-file", problem.file),
        ...(problem.line
          ? [
              element(
                "span",
                "problem-location",
                `:${problem.line}${problem.column ? `:${problem.column}` : ""}`,
              ),
            ]
          : []),
      );
    }
    row.append(element("span", "problem-message", problem.message));
    row.title = problem.detail || problem.message;
    row.onclick = async () => {
      selectedProblemDetail = [
        `${problem.source} ${problem.severity}: ${problem.message}`,
        problem.file
          ? `File: ${problem.file}${problem.line ? ` line ${problem.line}` : ""}${problem.column ? ` column ${problem.column}` : ""}`
          : "",
        problem.at ? `Time: ${new Date(problem.at).toLocaleTimeString()}` : "",
        problem.detail && problem.detail !== problem.message
          ? problem.detail
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      renderProblems();
      if (!problem.file) return;
      await openFile(problem.file);
      if (problem.line && editor?.getModel()) {
        editor.setPosition({
          lineNumber: problem.line,
          column: problem.column ?? 1,
        });
        editor.revealLineInCenter(problem.line);
        editor.focus();
      }
    };
    return row;
  });
  list.replaceChildren(...rows);
  updateProblemsBadge();
}

function installProblemCapture() {
  window.addEventListener("error", (event) => {
    ingestProblem({
      source: "Runtime",
      severity: "error",
      message: event.message || "Runtime error",
      file: event.filename || undefined,
      line: event.lineno || undefined,
      column: event.colno || undefined,
      detail: event.error instanceof Error ? event.error.stack : undefined,
    });
  });
  window.addEventListener("unhandledrejection", (event) => {
    ingestProblem({
      source: "Runtime",
      severity: "error",
      message: `Unhandled rejection: ${String(event.reason).slice(0, 500)}`,
      detail:
        event.reason instanceof Error ? event.reason.stack : String(event.reason),
    });
  });
  document.addEventListener("securitypolicyviolation", (event) => {
    ingestProblem({
      source: "CSP",
      severity: "error",
      message: `CSP violation: ${event.violatedDirective} blocked ${event.blockedURI || "inline"}`,
      file: event.sourceFile || undefined,
      line: event.lineNumber || undefined,
      column: event.columnNumber || undefined,
      detail: event.originalPolicy,
    });
  });
  for (const level of ["error", "warn"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      ingestProblem({
        source: "Console",
        severity: level === "error" ? "error" : "warning",
        message: args.map(String).join(" ").slice(0, 500),
        detail: args.map(String).join("\n"),
      });
      original(...args);
    };
  }
  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    const data = event.data as {
      type?: string;
      diagnostic?: ProblemDiagnostic;
    };
    if (data?.type === "akho/diagnostic" && data.diagnostic?.message) {
      ingestProblem(data.diagnostic);
    }
  });
  let editorFieldCounter = 0;
  const tagEditorFields = () => {
    for (const field of document.querySelectorAll<HTMLTextAreaElement>(
      ".monaco-editor textarea",
    )) {
      if (!field.id) {
        editorFieldCounter += 1;
        field.id = `editor-input-${editorFieldCounter}`;
      }
      if (!field.name) field.name = field.id;
      if (!field.getAttribute("autocomplete")) {
        field.setAttribute("autocomplete", "off");
      }
      if (!field.getAttribute("aria-label")) {
        field.setAttribute("aria-label", "Editor input");
      }
    }
  };
  tagEditorFields();
  new MutationObserver(tagEditorFields).observe(document.body, {
    childList: true,
    subtree: true,
  });
  monaco.editor.onDidChangeMarkers(() => {
    updateProblemsBadge();
    if (openPanel === "problems") renderProblems();
  });
}

function wirePanel() {
  for (const tab of panelTabs) {
    tab.onclick = () => togglePanel(tab.dataset.panel as PanelTab);
  }
  byId("panel-close").onclick = () => showPanel(null);
  byId("problems-clear").onclick = () => {
    runtimeProblems = [];
    selectedProblemDetail = "";
    renderProblems();
  };
  byId<HTMLInputElement>("logs-search").oninput = () => renderLogs();
  byId<HTMLSelectElement>("logs-severity").onchange = () => renderLogs();
  byId<HTMLSelectElement>("logs-source").onchange = () => renderLogs();
  byId<HTMLButtonElement>("logs-pause").onclick = (event) => {
    logsPaused = !logsPaused;
    const button = event.currentTarget as HTMLButtonElement;
    button.textContent = logsPaused ? "Resume" : "Pause";
    button.title = logsPaused ? "Resume log updates" : "Pause log updates";
    button.setAttribute("aria-pressed", String(logsPaused));
    if (logsPaused) renderLogs();
    else void refreshLogs(true);
  };
  byId("logs-clear").onclick = () => {
    logsClearedText = logsRawText;
    byId<HTMLButtonElement>("logs-restore").hidden = false;
    renderLogs();
  };
  byId("logs-restore").onclick = () => {
    logsClearedText = null;
    byId<HTMLButtonElement>("logs-restore").hidden = true;
    renderLogs(true);
  };
  byId("logs-copy").onclick = () => {
    if (!logsFiltered.length) {
      noticeGentle("No filtered log entries to copy.");
      return;
    }
    void navigator.clipboard?.writeText(formatLogEntries(logsFiltered));
  };
  byId("logs-save").onclick = saveFilteredLogs;
  setInterval(() => {
    if (openPanel === "logs" && !logsPaused) void refreshLogs();
  }, 3000);
  const refreshToolStatus = async () => {
    try {
      const status = await desktop.toolsStatus();
      runtimeProblems = replaceProblemsBySource(
        runtimeProblems,
        ["CodeReview", "GitHubMCP"],
        toolStatusProblems(status),
      );
      updateProblemsBadge();
      if (openPanel === "problems") renderProblems();
    } catch {}
  };
  void refreshToolStatus();
  setInterval(() => void refreshToolStatus(), 4000);
}

interface TerminalSession {
  id: string;
  name: string;
  pane: HTMLPreElement;
  rawText: string;
  offset: number;
  exited: boolean;
  polling?: boolean;
}
const terminals: TerminalSession[] = [];
let activeTerminal: TerminalSession | undefined;
let terminalCounter = 0;
let terminalSplit = false;

function stripAnsi(text: string): string {
  return text
    .replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[()][0-9A-B]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

function terminalSize(pane: HTMLElement): { cols: number; rows: number } {
  return {
    cols: Math.max(20, Math.floor(pane.clientWidth / 7.2) || 80),
    rows: Math.max(5, Math.floor(pane.clientHeight / 18) || 24),
  };
}

function renderTerminalTabs() {
  const tabs = byId("terminal-tabs");
  tabs.replaceChildren(
    ...terminals.map((session) => {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.role = "tab";
      tab.textContent = session.name;
      tab.setAttribute("aria-selected", String(session === activeTerminal));
      tab.className =
        "terminal-tab" + (session === activeTerminal ? " active" : "");
      tab.onclick = () => {
        activeTerminal = session;
        renderTerminalTabs();
        layoutTerminals();
        session.pane.focus();
      };
      return tab;
    }),
  );
}

function layoutTerminals() {
  const host = byId("terminal-panes");
  const visible = terminalSplit
    ? terminals.slice(-2)
    : activeTerminal
      ? [activeTerminal]
      : [];
  host.replaceChildren(...visible.map((s) => s.pane));
  for (const session of visible) {
    const { cols, rows } = terminalSize(session.pane);
    void desktop.terminalResize(session.id, cols, rows).catch(() => undefined);
  }
}

function renderTerminal(session: TerminalSession) {
  session.pane.replaceChildren(
    ...ansiSegments(session.rawText).map((segment) => {
      const span = element("span", segment.className, segment.text);
      if (segment.style) span.setAttribute("style", segment.style);
      return span;
    }),
  );
}

async function pollTerminal(session: TerminalSession) {
  if (session.polling) return;
  session.polling = true;
  try {
    const result = await desktop.terminalOutput(session.id, session.offset);
    if (result.data) {
      session.offset = result.offset;
      const atEnd =
        session.pane.scrollTop + session.pane.clientHeight >=
        session.pane.scrollHeight - 40;
      const chunk = stripAnsi(result.data);
      session.rawText = (session.rawText + result.data).slice(-200000);
      renderTerminal(session);
      for (const problem of matchProblemsInText(chunk)) {
        ingestProblem(problem);
      }
      if (atEnd) session.pane.scrollTop = session.pane.scrollHeight;
    }
    if (result.exited !== null && !session.exited) {
      session.exited = true;
      session.rawText += `\n\x1b[33m[process exited ${result.exited}]\x1b[0m\n`;
      renderTerminal(session);
    }
  } catch {
    // Session gone after kill or workspace switch.
  } finally {
    session.polling = false;
  }
}

async function newTerminal() {
  const pane = document.createElement("pre");
  pane.className = "terminal-pane";
  pane.tabIndex = 0;
  pane.setAttribute("aria-label", "Terminal");
  byId("terminal-panes").append(pane);
  const { cols, rows } = terminalSize(pane);
  const { id } = await desktop.terminalCreate(cols, rows);
  terminalCounter += 1;
  const session: TerminalSession = {
    id,
    name: `bash ${terminalCounter}`,
    pane,
    rawText: "",
    offset: 0,
    exited: false,
  };
  terminals.push(session);
  activeTerminal = session;
  pane.addEventListener("keydown", (event) => {
    let data: string | undefined;
    if (event.ctrlKey && event.key.length === 1) {
      data = String.fromCharCode(event.key.toUpperCase().charCodeAt(0) - 64);
    } else if (event.key === "Enter") data = "\r";
    else if (event.key === "Backspace") data = "\x7f";
    else if (event.key === "Tab") data = "\t";
    else if (event.key === "ArrowUp") data = "\x1b[A";
    else if (event.key === "ArrowDown") data = "\x1b[B";
    else if (event.key === "ArrowRight") data = "\x1b[C";
    else if (event.key === "ArrowLeft") data = "\x1b[D";
    else if (event.key.length === 1 && !event.metaKey) data = event.key;
    if (data !== undefined) {
      event.preventDefault();
      void desktop.terminalInput(session.id, data).catch(() => undefined);
      setTimeout(() => void pollTerminal(session), 60);
    }
  });
  pane.addEventListener("click", () => {
    activeTerminal = session;
    renderTerminalTabs();
  });
  renderTerminalTabs();
  layoutTerminals();
  pane.focus();
  return session;
}

function resetTerminals() {
  terminals.length = 0;
  activeTerminal = undefined;
  terminalSplit = false;
  renderTerminalTabs();
  layoutTerminals();
}

function focusTerminal() {
  if (!terminals.length) {
    void newTerminal().catch((error) => {
      byId("terminal-panes").textContent = String(error?.message ?? error);
    });
  } else {
    layoutTerminals();
    activeTerminal?.pane.focus();
  }
}

function wireShellPanel() {
  byId("terminal-new").onclick = () => void newTerminal();
  byId("terminal-split").onclick = async () => {
    terminalSplit = !terminalSplit;
    if (terminalSplit && terminals.length < 2) await newTerminal();
    layoutTerminals();
    activeTerminal?.pane.focus();
  };
  byId("terminal-kill").onclick = async () => {
    if (!activeTerminal) return;
    const session = activeTerminal;
    await desktop.terminalKill(session.id);
    terminals.splice(terminals.indexOf(session), 1);
    activeTerminal = terminals[terminals.length - 1];
    renderTerminalTabs();
    layoutTerminals();
    activeTerminal?.pane.focus();
  };
  setInterval(() => {
    if (openPanel === "terminal" && !folderSwitching)
      for (const session of terminals) void pollTerminal(session);
  }, 150);
  wirePanelResize();
}

function wirePanelResize() {
  const panel = byId("bottom-panel");
  const saved = Number(localStorage.getItem("akho.panelHeight"));
  if (saved >= 120) panel.style.setProperty("--panel-height", `${saved}px`);
  let startY = 0;
  let startHeight = 0;
  let maximized = false;
  let restoreHeight = 0;
  const setPanelHeight = (height: number) => {
    const clamped = Math.min(window.innerHeight * 0.8, Math.max(120, height));
    panel.style.setProperty("--panel-height", `${clamped}px`);
    localStorage.setItem("akho.panelHeight", String(Math.round(clamped)));
    layoutTerminals();
  };
  const startResize = (event: PointerEvent) => {
    if (openPanel === null) return;
    event.preventDefault();
    const rect = panel.getBoundingClientRect();
    startY = event.clientY;
    startHeight = rect.height;
    const move = (e: PointerEvent) =>
      setPanelHeight(startHeight + (startY - e.clientY));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const handle = byId("panel-resize-handle");
  handle.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    startResize(event);
  });
  handle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const delta = event.key === "ArrowUp" ? 16 : -16;
    setPanelHeight(panel.getBoundingClientRect().height + delta);
  });
  panel.addEventListener("pointerdown", (event) => {
    const rect = panel.getBoundingClientRect();
    if (event.clientY - rect.top > 6) return;
    startResize(event);
  });
  panel.addEventListener("dblclick", (event) => {
    const rect = panel.getBoundingClientRect();
    if (event.clientY - rect.top > 6) return;
    if (maximized) {
      panel.style.setProperty("--panel-height", `${restoreHeight}px`);
      maximized = false;
    } else {
      restoreHeight = rect.height;
      panel.style.setProperty(
        "--panel-height",
        `${Math.floor(window.innerHeight * 0.8)}px`,
      );
      maximized = true;
    }
    layoutTerminals();
  });
}

function chatCommand(messageType: string, data: unknown = undefined) {
  closeOverlays();
  desktop.sendToChat(messageType, data);
}

async function commandsFor(): Promise<Command[]> {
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
      run: () => showOpenFolder(),
    },
    {
      label: "Close Folder",
      hint: active
        ? (active.displayPath ?? active.hostPath ?? active.path)
        : "No folder open",
      disabled: !active,
      run: () => {
        if (active) void closeFolder(active);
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
          ...settingsButtons
            .filter((button) => button.dataset.configTab)
            .map((button) => ({
              label: button.textContent!.trim(),
              run: () => openSettings(button),
            })),
          { label: "Toggle Explorer", hint: "Ctrl B", run: toggleExplorer },
        ]
      : []),
    ...(inProject
      ? [
          {
            label: "Search Workspace",
            hint: "Ctrl Shift F",
            run: openWorkspaceSearch,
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
            run: openQuickOpen,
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
    { label: "Model Servers", hint: "Ctrl ,", run: openSettings },
    { label: "Show Logs", run: showLogs },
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
        run: () => openFolderEntry(r.path),
      })),
  ];
}

function renderPalette() {
  const query = byId<HTMLInputElement>("palette-input").value;
  const commands: Command[] =
    paletteMode === "files"
      ? filterWorkspaceFiles(quickOpenFiles, query)
          .slice(0, 60)
          .map((path) => ({
            label: path,
            hint: "Open file",
            run: () => openFile(path),
          }))
      : paletteMode === "search"
        ? workspaceSearchResults.map((result) => ({
            label: `${result.filepath}:${result.lineNumber}`,
            hint: result.text.trim(),
            run: () => openSearchResult(result),
          }))
        : [...paletteCommands];
  if (paletteMode === "commands" && activeProjectId) {
    commands.push(
      { label: "Widen Chat", run: () => split.resizeChat(32) },
      { label: "Narrow Chat", run: () => split.resizeChat(-32) },
    );
  }
  const matches =
    paletteMode === "files" || paletteMode === "search"
      ? commands
      : commands.filter((c) =>
          `${c.label} ${c.hint ?? ""}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        );
  paletteIndex = Math.min(paletteIndex, Math.max(0, matches.length - 1));
  const items = matches.map((command, index) => {
    const item = element(
      "li",
      [
        index === paletteIndex && !command.disabled ? "selected" : "",
        command.disabled ? "disabled" : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    item.setAttribute("role", "option");
    item.setAttribute("aria-disabled", String(command.disabled === true));
    item.setAttribute(
      "aria-selected",
      String(index === paletteIndex && !command.disabled),
    );
    item.append(
      element("span", "", command.label),
      element("span", "hint", command.hint ?? ""),
    );
    item.onmousemove = () => {
      if (!command.disabled && paletteIndex !== index) {
        paletteIndex = index;
        renderPalette();
      }
    };
    item.onclick = () => runCommand(command);
    return item;
  });
  if (!matches.length && paletteMode === "search") {
    items.push(element("li", "hint", workspaceSearchStatus));
  }
  byId("palette-list").replaceChildren(...items);
  byId("palette-list").children[paletteIndex]?.scrollIntoView({
    block: "nearest",
  });
  return matches;
}

function runCommand(command: Command) {
  if (command.disabled) return;
  closeOverlays();
  void command.run();
}

async function openPalette() {
  resetWorkspaceSearch();
  paletteMode = "commands";
  paletteCommands = await commandsFor();
  paletteIndex = 0;
  const input = byId<HTMLInputElement>("palette-input");
  input.placeholder = "Type a command or folder name";
  input.value = "";
  setOverlay(byId("palette"));
  renderPalette();
  input.focus();
}

function updateWorkspaceSearch(query: string) {
  resetWorkspaceSearch();
  const request = workspaceSearchRequest;
  const projectId = activeProjectId;
  const text = query.trim();
  workspaceSearchResults = [];
  workspaceSearchStatus = text
    ? "Searching workspace..."
    : "Enter a search term";
  renderPalette();
  if (!text || !projectId) return;

  workspaceSearchTimer = setTimeout(async () => {
    try {
      const results = await desktop.searchWorkspace(text, 200);
      if (
        request !== workspaceSearchRequest ||
        projectId !== activeProjectId ||
        paletteMode !== "search" ||
        byId("palette").hidden
      ) {
        return;
      }
      workspaceSearchResults = results;
      workspaceSearchStatus = results.length
        ? `${results.length} matches`
        : "No matches";
    } catch (error) {
      if (
        request !== workspaceSearchRequest ||
        projectId !== activeProjectId ||
        paletteMode !== "search" ||
        byId("palette").hidden
      ) {
        return;
      }
      workspaceSearchStatus =
        error instanceof Error ? error.message : "Workspace search failed";
    }
    renderPalette();
  }, 180);
}

function openWorkspaceSearch() {
  resetWorkspaceSearch();
  paletteMode = "search";
  workspaceSearchResults = [];
  workspaceSearchStatus = "Enter a search term";
  paletteIndex = 0;
  const input = byId<HTMLInputElement>("palette-input");
  input.placeholder = "Search text in workspace files";
  input.value = "";
  setOverlay(byId("palette"));
  renderPalette();
  input.focus();
}

async function openSearchResult(result: WorkspaceSearchResult) {
  await openFile(result.filepath);
  const position = { lineNumber: result.lineNumber, column: 1 };
  if (editor?.getModel()) {
    editor.setPosition(position);
    editor.revealLineInCenter(result.lineNumber);
    editor.focus();
  }
}

async function openQuickOpen() {
  if (!activeProjectId) return;
  resetWorkspaceSearch();
  const projectId = activeProjectId;
  paletteMode = "files";
  quickOpenFiles = [];
  paletteIndex = 0;
  const input = byId<HTMLInputElement>("palette-input");
  input.placeholder = "Type a file name or path";
  input.value = "";
  setOverlay(byId("palette"));
  byId("palette-list").replaceChildren(
    element("li", "hint", "Indexing workspace files..."),
  );
  input.focus();
  const files = await collectWorkspaceFiles((dir) => desktop.list(dir));
  if (projectId !== activeProjectId || byId("palette").hidden) return;
  quickOpenFiles = files;
  renderPalette();
}

function wirePalette() {
  const input = byId<HTMLInputElement>("palette-input");
  input.oninput = () => {
    paletteIndex = 0;
    if (paletteMode === "search") updateWorkspaceSearch(input.value);
    else renderPalette();
  };
  input.onkeydown = (event) => {
    const matches = renderPalette();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      let next = paletteIndex;
      for (let i = 0; i < matches.length; i++) {
        next = (next + step + matches.length) % matches.length;
        if (!matches[next].disabled) break;
      }
      paletteIndex = next;
      renderPalette();
    } else if (event.key === "Enter" && matches[paletteIndex]) {
      runCommand(matches[paletteIndex]);
    }
  };
}

function focusNextPane() {
  if (!activeProjectId || overlays.some((overlay) => !overlay.hidden)) return;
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
    "open-folder": () => showOpenFolder(),
    "close-folder": async () => {
      closeOverlays();
      const state = await desktop.projects();
      const project = state.projects.find((p) => p.id === state.activeId);
      if (project) void closeFolder(project);
    },
    "close-tab-or-folder": async () => {
      if (activeTab) {
        void closeTab(activeTab);
        return;
      }
      const state = await desktop.projects();
      const project = state.projects.find((p) => p.id === state.activeId);
      if (project) void closeFolder(project);
    },
    palette: openPalette,
    "quick-open": openQuickOpen,
    settings: openSettings,
    "ssh-models": () => {
      void openSettings();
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
    "show-logs": showLogs,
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
      void openSettings(
        settingsButtons.find(
          (item) => item.dataset.configTab === button.dataset.configTab,
        )!,
      );
  }
  wireSettings();
  wirePalette();
  wireShellPanel();
  wirePanel();
installProblemCapture();
  wireExplorerOperations();
  monaco.editor.onDidChangeMarkers(() => {
    if (openPanel === "problems") renderProblems();
  });
  byId("home").onclick = () => void desktop.activate(null);
  byId("welcome-open").onclick = () => void showOpenFolder();
  byId("welcome-settings").onclick = () => void openSettings();
  byId("menu-file").onclick = () => {
    const menu = byId("file-menu");
    menu.hidden = !menu.hidden;
    byId("menu-file").setAttribute("aria-expanded", String(!menu.hidden));
  };
  byId("file-menu-open").onclick = () => void showOpenFolder();
  byId("file-menu-close").onclick = () => runShortcut("close-folder");
  byId("file-menu-settings").onclick = () => {
    closeOverlays();
    void openSettings();
  };
  byId("folder-browser-up").onclick = () => {
    if (folderBrowserParent !== null) void showOpenFolder(folderBrowserParent);
  };
  byId("folder-browser-open").onclick = () =>
    void openFolderEntry(folderBrowserOpenTarget());
  byId<HTMLInputElement>("folder-browser-input").oninput =
    updateFolderBrowserOpenButton;
  byId("folder-browser-cancel").onclick = cancelOpenFolder;
  byId<HTMLInputElement>("folder-browser-filter").oninput = renderFolderEntries;
  for (const view of ["list", "grid"] as const) {
    byId("folder-browser-view-" + view).onclick = () => {
      folderBrowserView = view;
      localStorage.setItem("akho.folderBrowserView", view);
      renderFolderEntries();
    };
  }
  byId("folder-browser-go").onclick = () =>
    void showOpenFolder(
      byId<HTMLInputElement>("folder-browser-input").value.trim(),
    );
  byId<HTMLInputElement>("folder-browser-input").onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void openFolderEntry(folderBrowserOpenTarget());
    }
  };
  for (const overlay of overlays) {
    overlay.onclick = (event) => {
      if (event.target === overlay) {
        closeOverlays();
      }
    };
  }
  document
    .querySelectorAll<HTMLElement>(".close-overlay")
    .forEach((button) => (button.onclick = closeOverlays));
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
      if (!overlays.some((o) => !o.hidden)) return;
      event.preventDefault();
      event.stopPropagation();
      const edit = byId<HTMLDetailsElement>("provider-add");
      if (!settings.hidden && edit.open) {
        resetProviderForm();
        edit.open = false;
        return;
      }
      const search = byId<HTMLInputElement>("settings-search");
      if (!settings.hidden && search.value) {
        search.value = "";
        applySettingsSearch("");
        return;
      }
      closeOverlays();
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
      !overlays.some((overlay) => !overlay.hidden) &&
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
      !overlays.some((overlay) => !overlay.hidden) &&
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "p" &&
      inEditorNavigation
    ) {
      event.preventDefault();
      event.stopPropagation();
      void openQuickOpen();
    }
    if (
      activeProjectId &&
      !overlays.some((overlay) => !overlay.hidden) &&
      (event.ctrlKey || event.metaKey) &&
      event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "f" &&
      inEditorNavigation
    ) {
      event.preventDefault();
      event.stopPropagation();
      openWorkspaceSearch();
      return;
    }
    if (
      activeProjectId &&
      !overlays.some((overlay) => !overlay.hidden) &&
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
      !overlays.some((overlay) => !overlay.hidden) &&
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

  const settleReview = (accept: boolean) => {
    if (
      !review?.txId ||
      !reviewScope?.txIds.includes(review.txId) ||
      !activeProjectId
    ) {
      return;
    }
    desktop.settleDiff(accept, {
      sessionId: reviewScope.sessionId,
      txId: review.txId,
      workspaceId: activeProjectId,
    });
  };
  byId("hide-review").onclick = hideReview;

  byId("accept").onclick = () => settleReview(true);
  byId("reject").onclick = () => settleReview(false);
  byId("previous-change").onclick = () => goToChange(-1);
  byId("next-change").onclick = () => goToChange(1);
  byId("reject-change").onclick = rejectCurrentChange;
  byId("accept-change").onclick = acceptCurrentChange;
  byId("undo-change").onclick = undoRejectedChange;

  const reviewShortcuts: Record<string, () => void> = {
    "Alt+ArrowUp": () => goToChange(-1),
    "Alt+ArrowDown": () => goToChange(1),
    "Alt+Backspace": rejectCurrentChange,
    "Ctrl+z": undoRejectedChange,
    "Ctrl+Shift+Backspace": () => settleReview(false),
    "Ctrl+Enter": () => settleReview(true),
  };
  window.addEventListener(
    "keydown",
    (event) => {
      const inReview =
        event.target === document.body ||
        byId("editor-pane").contains(event.target as Node);
      if (!review || !inReview || overlays.some((o) => !o.hidden)) return;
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
    if (!tab?.planPreview || review) return;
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
  window.addEventListener("focus", scheduleGitRefresh);
  desktop.onFilesChanged((dir) => {
    scheduleGitRefresh();
    const container =
      dir === "."
        ? tree
        : tree.querySelector<HTMLElement>(`[data-dir="${CSS.escape(dir)}"]`);
    if (container && !container.hidden && container.dataset.depth) {
      void renderDir(dir, container, Number(container.dataset.depth));
    }
  });
  desktop.onPlanState((state) => {
    syncPlanPanel(state);
  });
  desktop.onModelState((state) => {
    modelState = state;
    renderSettingsState();
    renderSavedLine();
  });
  wireSettingsPage();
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
      showReview(state);
    } else if (state.status === "closed") {
      closeReview(state);
    }
  });
  desktop.onCommand(runShortcut);
  desktop.onProjects((state) => {
    renderProjectTabs(state);
    void switchProject(state);
  });

  const boundsObserver = new ResizeObserver(syncChatBounds);
  boundsObserver.observe(app);
  boundsObserver.observe(chatSlot);
  boundsObserver.observe(byId("editor-pane"));
  boundsObserver.observe(settingsMain);
  const state = await desktop.projects();
  renderProjectTabs(state);
  activeProjectId = "";
  await switchProject(state);
  syncChatBounds();
  setInterval(() => void refreshWelcomeModels(), 15000);
}

void init();
