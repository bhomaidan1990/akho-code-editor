import type * as monaco from "monaco-editor/editor";
import type { ApplyState, HostApi, ProjectState, ReviewState } from "../../integration/hostApi.ts";
import { byId, element } from "../shared/dom.ts";
import { askGentle, noticeGentle } from "../shared/gentle.ts";
import { fileIcon } from "../shared/icons.ts";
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
} from "./editorGroups.ts";
import { EditorGroupViewStateStore } from "./editorGroupViewState.ts";
import {
  NavigationHistory,
  type NavigationLocation,
} from "./navigationHistory.ts";
import {
  isManagedPlanPath,
  managedPlanRelativePath,
  renderPlanPreview,
} from "../planning/planPreview.ts";
import {
  reviewKey,
  saveTab,
  sessionReviews,
  type ReviewTabState,
  type Tab,
} from "../review/review.ts";
import type { EditorGroupLayout } from "../workspace/workspaceSplit.tsx";

export function extensionOf(path: string): string {
  return path.split(".").pop()?.toLowerCase() ?? "";
}

export interface EditorTabsDeps {
  desktop: HostApi;
  monaco: typeof monaco;
  getEditorOptions: () => monaco.editor.IStandaloneEditorConstructionOptions;
  getActiveProjectId: () => string | null;
  syncChatBounds: () => void;
  closeOverlays: () => void;
  ensureEditorVisible: () => void;
  chatCommand: (messageType: string, data?: unknown) => void;
  getApp: () => HTMLElement;
  getEditorHost: () => HTMLDivElement;
  getTabsEl: () => HTMLDivElement;
  onGroupActivated: () => void;
  focusDiffEditor: () => void;
  getReview: () => ApplyState | undefined;
  hideReview: () => void;
  findPending: (txId: string) => ApplyState | undefined;
  setPendingOpenTxId: (txId: string) => void;
  openReviewTab: (state: ApplyState) => void;
  getReviewQueue: () => ApplyState[];
  getReviewScope: () => ReviewState | undefined;
  getReviewTabState: () => ReviewTabState;
  closeReviewTab: (txId: string) => void;
  closeAllReviewTabs: () => void;
  isActivePlanPath: (path: string) => boolean;
  deleteManagedPlan: (path: string) => Promise<void>;
  pruneReviewProject: (projectId: string) => void;
  isPlanRunning: () => boolean;
  runShortcut: (command: string) => void;
  mountLayout: (host: HTMLElement) => EditorGroupLayout;
  renderPdf: typeof import("./pdfPreview.ts").renderPdf;
}

export function createEditorTabs(deps: EditorTabsDeps) {
  const editorHost = deps.getEditorHost();
  const tabsEl = deps.getTabsEl();
  let tabs: Tab[] = [];
  let workspacePath = "";
  let activeTab: Tab | undefined;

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
    if (!deps.getActiveProjectId()) return undefined;
    let history = navigationHistories.get(deps.getActiveProjectId()!);
    if (!history) {
      history = new NavigationHistory();
      navigationHistories.set(deps.getActiveProjectId()!, history);
    }
    return history;
  }

  function recordCurrentNavigation() {
    if (
      restoringNavigation ||
      deps.getReview() ||
      !deps.getActiveProjectId() ||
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
    const projectId = deps.getActiveProjectId();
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
      if (projectId !== deps.getActiveProjectId()) return;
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

  function languageFor(path: string) {
    const ext = "." + path.split(".").pop();
    return deps.monaco.languages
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
    if (!deps.getActiveProjectId()) return;
    const group = getEditorGroup(editorGroupsState, groupId);
    const view = editorGroupViews.get(groupId);
    if (!group?.activePath || !view?.editor) return;
    const tab = groupTab(group.activePath);
    if (!tab || view.editor.getModel() !== tab.model) return;
    editorGroupViewStates.set(
      deps.getActiveProjectId()!,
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
    deps.onGroupActivated();
  }

  function showGroupPreview(view: EditorGroupView, tab: Tab | undefined) {
    const showImage = Boolean(tab?.imageDataUrl) && !deps.getReview();
    const pdf = !deps.getReview() && tab?.pdfData ? tab : undefined;
    if (view.pdfTab !== pdf) {
      view.pdfDispose?.();
      view.pdfTab = pdf;
      view.pdfDispose = pdf
        ? deps.renderPdf(view.pdfPreview, pdf.pdfData!, pdf.path)
        : undefined;
    }
    view.imagePreview.hidden = !showImage;
    view.pdfPreview.hidden = !pdf;
    const binary = !deps.getReview() && tab?.binary ? tab : undefined;
    view.binaryPreview.hidden = !binary;
    if (binary) view.binaryName.textContent = binary.path;
    const plan = !deps.getReview() && tab?.planPreview ? tab : undefined;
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
      const active = deps.isActivePlanPath(plan.path);
      const running = active && deps.isPlanRunning();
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
          void deps.deleteManagedPlan(deleteButton.dataset.planDelete ?? plan.path);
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
      deps.getActiveProjectId()
    ) {
      editorGroupViewStates.set(
        deps.getActiveProjectId()!,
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
        deps.getActiveProjectId()
          ? (editorGroupViewStates.get(deps.getActiveProjectId()!, groupId, tab.path) ??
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
    view.editor = deps.monaco.editor.create(groupEditor, deps.getEditorOptions());
    view.editor.addCommand(deps.monaco.KeyMod.CtrlCmd | deps.monaco.KeyCode.KeyS, () => {
      setActiveEditorGroup(groupId, false);
      void saveActive();
    });
    view.editor.addAction({
      id: "continue.editSelection." + groupId,
      label: "Edit Selection with AI",
      keybindings: [deps.monaco.KeyMod.CtrlCmd | deps.monaco.KeyCode.KeyI],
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
        deps.getReview() ||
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
        button.onclick = () => deps.runShortcut(button.dataset.command!);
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
    const projectKeyForLayout = deps.getActiveProjectId() ?? "home";
    editorGroupLayout?.update(
      editorGroupsState,
      new Map([...editorGroupViews].map(([id, view]) => [id, view.pane])),
      projectKeyForLayout,
      (splitId, sizes) => {
        if ((deps.getActiveProjectId() ?? "home") !== projectKeyForLayout) return;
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
    editorGroupLayout = deps.mountLayout(editorGroupHost);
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
    if (!deps.getActiveProjectId()) return;
    saveGroupViewState(editorGroupsState.activeGroupId);
    editorGroupsState = activateEditorGroup(editorGroupsState, groupId);
    const next = splitActiveEditorGroup(editorGroupsState, orientation);
    if (next === editorGroupsState) {
      syncAllGroupViews();
      return;
    }
    editorGroupsState = next;
    const seeded = getEditorGroup(next, next.activeGroupId)?.activePath;
    if (deps.getActiveProjectId() && seeded) {
      editorGroupViewStates.set(
        deps.getActiveProjectId()!,
        next.activeGroupId,
        seeded,
        editorGroupViewStates.get(deps.getActiveProjectId()!, groupId, seeded),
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
    deps.onGroupActivated();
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
    if (deps.getActiveProjectId()) {
      editorGroupViewStates.set(
        deps.getActiveProjectId()!,
        targetGroupId,
        path,
        editorGroupViewStates.get(deps.getActiveProjectId()!, sourceGroupId, path),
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
    if (!deps.getActiveProjectId()) return;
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
    if (deps.getActiveProjectId())
      editorGroupViewStates.deleteGroup(deps.getActiveProjectId()!, groupId);
    syncEditorGroupLayout();
    syncAllGroupViews();
    for (const tab of finalMemberships) {
      tabs = tabs.filter((candidate) => candidate !== tab);
      reportTab(tab, "closed");
      editorGroupViewStates.deleteFile(deps.getActiveProjectId() ?? "", tab.path);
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
        const selected = group.activePath === tab.path && !deps.getReview();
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

    const pending = sessionReviews(deps.getReviewQueue(), deps.getReviewScope());
    const reviewTabEls = deps.getReviewTabState().txIds.flatMap((txId, index) => {
      const state = pending.find((item) => reviewKey(item) === txId);
      if (!state) return [];
      const selected = deps.getReview()?.txId === txId;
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
        deps.closeReviewTab(txId);
      };
      item.append(name, close);
      item.onclick = () => deps.openReviewTab(state);
      item.onauxclick = (event) => {
        if (event.button === 1) {
          event.preventDefault();
          deps.closeReviewTab(txId);
        }
      };
      return [item];
    });
    const closeAll = element("button", "review-close-all", "Close all");
    closeAll.type = "button";
    closeAll.tabIndex = -1;
    closeAll.setAttribute("aria-label", "Close all review tabs");
    closeAll.title = "Close all review tabs; pending edits stay open";
    closeAll.onclick = deps.closeAllReviewTabs;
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
          const txId = deps.getReviewTabState().txIds[index];
          if (txId) deps.closeReviewTab(txId);
        }
      };
    }
    reviewTabsEl?.replaceChildren(
      ...reviewTabEls,
      ...(reviewTabEls.length ? [closeAll] : []),
    );
    if (focusedTabs)
      focusedTabs.querySelector<HTMLElement>(".tab.active")?.focus();
    deps.getApp().classList.toggle(
      "has-file",
      tabs.length > 0 || deps.getReviewTabState().txIds.length > 0,
    );
    const selectedPath = deps.getReview()?.filepath
      ? toRelative(deps.getReview()!.filepath ?? "")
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

  function showPreview(tab: Tab | undefined) {
    const view = editorGroupViews.get(editorGroupsState.activeGroupId);
    if (view) showGroupPreview(view, tab);
  }

  function reportTab(tab: Tab, change: "opened" | "closed") {
    if (deps.getActiveProjectId()) {
      deps.desktop.tabChanged(deps.getActiveProjectId()!, change, tab.model.uri.toString());
    }
  }

  function reportEdits(model: monaco.editor.ITextModel) {
    let before = model.getValue();
    model.onDidChangeContent(({ changes, isFlush }) => {
      const fileContentsBefore = before;
      before = model.getValue();
      const edit = changes.at(-1);
      if (!deps.getActiveProjectId() || !edit || isFlush) return;
      const { startLineNumber, startColumn, endLineNumber, endColumn } =
        edit.range;
      const start = { line: startLineNumber - 1, character: startColumn - 1 };
      const cursor = model.getPositionAt(edit.rangeOffset + edit.text.length);
      deps.desktop.fileEdited(deps.getActiveProjectId()!, {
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
        workspaceDir: deps.monaco.Uri.file(workspacePath).toString(),
      });
    });
  }

  function activate(tab: Tab, groupId = editorGroupsState.activeGroupId) {
    if (!deps.getReview()) recordCurrentNavigation();
    saveGroupViewState(editorGroupsState.activeGroupId);
    editorGroupsState = addEditorTab(editorGroupsState, groupId, tab.path);
    activeTab = tab;
    const view = editorGroupViews.get(groupId);
    if (view?.editor) editor = view.editor;
    reportTab(tab, "opened");
    syncGroupView(groupId);
    if (deps.getReview()) {
      renderTabs();
      deps.hideReview();
      return;
    }
    renderTabs();
    deps.onGroupActivated();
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
    if (deps.getActiveProjectId()) {
      editorGroupViewStates.set(deps.getActiveProjectId()!, groupId, tab.path, undefined);
    }
    syncGroupView(groupId);
    if (remaining.length === 0) {
      tabs = tabs.filter((candidate) => candidate !== tab);
      reportTab(tab, "closed");
      editorGroupViewStates.deleteFile(deps.getActiveProjectId() ?? "", tab.path);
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
    const pending = txId ? deps.findPending(txId) : undefined;
    if (pending) {
      deps.openReviewTab(pending);
      deps.desktop.sendToChat("desktop/focusSettings", "navigation");
      deps.focusDiffEditor();
      if (pending.kind === "create") return true;
    } else {
      if (txId) {
        deps.setPendingOpenTxId(txId);
        return false;
      }
      if (deps.getReview()) deps.hideReview();
    }
    const relative = toRelative(pending?.filepath ?? path);
    const projectId = deps.getActiveProjectId();
    let groupId = targetGroupId ?? editorGroupsState.activeGroupId;
    let tab = groupTab(relative);
    if (tab?.planPreview && !pending) {
      let content: string;
      try {
        content = await deps.desktop.read(relative);
      } catch (error) {
        noticeGentle(
          `Could not open PLAN.md: ${error instanceof Error ? error.message : "Could not read the managed plan."}`,
        );
        return false;
      }
      if (projectId !== deps.getActiveProjectId()) return false;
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
            pdfData = await deps.desktop.readPdf(relative);
          } else {
            imageDataUrl = (await deps.desktop.readImage(relative)).dataUrl;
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
          content = await deps.desktop.read(relative);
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
      if (projectId !== deps.getActiveProjectId()) return false;
      if (!getEditorGroup(editorGroupsState, groupId)) {
        groupId = editorGroupsState.activeGroupId;
      }
      tab = groupTab(relative);
      if (!tab) {
        const model = deps.monaco.editor.createModel(
          content,
          imageDataUrl || pdfData || binary ? undefined : languageFor(relative),
          deps.monaco.Uri.file(workspacePath + "/" + relative),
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
    deps.closeOverlays();
    const opened = await openFile(relative);
    if (!opened) return;
    deps.ensureEditorVisible();
    if (!managed) {
      focusGroupEditor(editorGroupsState.activeGroupId);
      deps.syncChatBounds();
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
    deps.syncChatBounds();
  }

  function insertText(text: string) {
    const selection =
      deps.getReview() ||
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
    const range = new deps.monaco.Range(
      startLineNumber,
      1,
      endLineNumber,
      model.getLineMaxColumn(endLineNumber),
    );
    deps.chatCommand("setCodeToEdit", {
      filepath: model.uri.toString(),
      range: {
        start: { line: startLineNumber - 1, character: 0 },
        end: { line: endLineNumber - 1, character: range.endColumn - 1 },
      },
      contents: model.getValueInRange(range),
    });
    deps.desktop.sendToChat("desktop/focusSettings", "content");
    deps.desktop.sendToChat("focusEdit", undefined);
  }

  async function saveActive() {
    if (!activeTab || deps.getReview()) {
      return;
    }
    await saveTab(activeTab, deps.desktop, confirm);
    renderTabs();
  }

  function pruneProjectTabs(state: ProjectState) {
    const live = new Set(state.projects.map((p) => p.id));
    for (const [id, saved] of projectTabs) {
      if (live.has(id)) continue;
      saved.tabs.forEach((tab) => tab.model.dispose());
      editorGroupViewStates.deleteProject(id);
      deps.pruneReviewProject(id);
      projectTabs.delete(id);
      navigationHistories.delete(id);
    }
  }

  return {
    renderTabs,
    showPreview,
    getGroupTabsEl: (groupId: string) => editorGroupViews.get(groupId)?.tabsEl,
    openFile,
    openManagedPlan,
    closeTab,
    activate,
    insertText,
    editSelection,
    saveActive,
    navigateHistory,
    recordCurrentNavigation,
    initializeEditorGroupWorkbench,
    syncEditorGroupLayout,
    syncAllGroupViews,
    setActiveEditorGroup,
    splitEditorGroup,
    focusEditorGroupRelative,
    moveActiveTabToNextGroup,
    closeEditorGroupById,
    saveGroupViewState,
    groupTab,
    languageFor,
    toRelative,
    pruneProjectTabs,
    getTabs: () => tabs,
    getActiveTab: () => activeTab,
    getEditor: () => editor,
    getGroupsState: () => editorGroupsState,
    getGroupHost: () => editorGroupHost,
    getWorkspacePath: () => workspacePath,
    setWorkspacePath: (path: string) => {
      workspacePath = path;
    },
    getProjectTabs: (projectId: string) => projectTabs.get(projectId)?.tabs,
    getProjectState: (projectId: string) => projectTabs.get(projectId),
    saveCurrentProject: (projectId: string) => {
      projectTabs.set(projectId, {
        tabs,
        activeTab,
        groups: editorGroupsState,
      });
    },
    clearGroupViewModels: () => {
      for (const view of editorGroupViews.values()) {
        view.editor?.setModel(null);
        view.currentPath = undefined;
      }
    },
    restoreProject: (projectId: string | null) => {
      const restored = projectId ? projectTabs.get(projectId) : undefined;
      tabs = restored?.tabs ?? [];
      editorGroupsState = restored?.groups ?? createEditorGroupsState();
      activeTab = groupTab(
        getEditorGroup(editorGroupsState, editorGroupsState.activeGroupId)
          ?.activePath,
      );
    },
    updateEditorOptions: (
      options: monaco.editor.IEditorOptions,
    ) => {
      for (const view of editorGroupViews.values())
        view.editor?.updateOptions(options);
      editor?.updateOptions(options);
    },
    cancelNavigationTimer: () => {
      if (navigationTimer) clearTimeout(navigationTimer);
    },
  };
}
