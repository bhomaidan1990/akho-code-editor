import type * as monaco from "monaco-editor/editor";
import type { ApplyState, HostApi, ReviewState } from "../../integration/hostApi.ts";
import { byId } from "../shared/dom.ts";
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
  selectReview,
  sessionReviews,
  type Tab,
  visibleReview,
} from "./review.ts";

export function reviewChangeCounts(
  changes: Pick<
    monaco.editor.ILineChange,
    | "modifiedStartLineNumber"
    | "modifiedEndLineNumber"
    | "originalStartLineNumber"
    | "originalEndLineNumber"
  >[],
): { added: number; removed: number } {
  const count = (start: number, end: number) => (end > 0 ? end - start + 1 : 0);
  return {
    added: changes.reduce(
      (sum, c) => sum + count(c.modifiedStartLineNumber, c.modifiedEndLineNumber),
      0,
    ),
    removed: changes.reduce(
      (sum, c) => sum + count(c.originalStartLineNumber, c.originalEndLineNumber),
      0,
    ),
  };
}

export interface ReviewDeps {
  desktop: HostApi;
  getActiveProjectId: () => string | null;
  toRelative: (path: string) => string;
  renderTabs: () => void;
  syncAllGroupViews: () => void;
  saveActiveGroupViewState: () => void;
  focusEditor: () => void;
  getTabs: () => Tab[];
  hosts: () => {
    editorGroupHost: HTMLElement;
    diffHost: HTMLElement;
    reviewBar: HTMLElement;
  };
  getDiffEditor: () => monaco.editor.IStandaloneDiffEditor | undefined;
  setDiffEditor: (editor: monaco.editor.IStandaloneDiffEditor) => void;
  createDiffEditor: () => monaco.editor.IStandaloneDiffEditor;
  createModel: (text: string, path: string) => monaco.editor.ITextModel;
}

export function createReviewWiring(deps: ReviewDeps) {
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
    projectId: string | null = deps.getActiveProjectId(),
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
      deps.getActiveProjectId() ?? "home",
      reviewScope?.sessionId ?? "unknown",
      txId,
    ].join("::");
  }

  function saveReviewViewState() {
    if (!review || !deps.getDiffEditor() || !activeReviewModelKey) return;
    const models = reviewModels.get(activeReviewModelKey);
    if (models) models.viewState = deps.getDiffEditor()!.saveViewState() ?? undefined;
  }

  function disposeReviewModelKey(key: string) {
    const models = reviewModels.get(key);
    if (!models) return;
    const active = deps.getDiffEditor()?.getModel();
    if (
      active?.original === models.original ||
      active?.modified === models.modified
    ) {
      deps.getDiffEditor()?.setModel(null);
      activeReviewModelKey = undefined;
    }
    reviewModels.dispose(key);
  }

  function disposeReviewModels(txId: string) {
    disposeReviewModelKey(reviewModelKey(txId));
  }

  let statsFor: monaco.editor.ILineChange[] | undefined;
  function renderStats(changes: monaco.editor.ILineChange[]) {
    if (statsFor === changes) return;
    statsFor = changes;
    const { added, removed } = reviewChangeCounts(changes);
    byId("review-stats").innerHTML =
      `<span class="added">+${added}</span><span class="removed">-${removed}</span>`;
  }

  function renderChanges() {
    if (!deps.getDiffEditor() || !review) return;
    const changes = reviewChanges ?? [];
    if (reviewChanges) {
      const line = deps.getDiffEditor()!.getModifiedEditor().getPosition()?.lineNumber ?? 1;
      byId("review-change").textContent = changes.length
        ? `Change ${changeAt(changes, line) + 1} of ${changes.length}`
        : "No changes left";
      renderStats(changes);
    } else {
      byId("review-change").textContent = "Computing bounded diff...";
    }
    for (const id of ["previous-change", "next-change", "reject-change", "accept-change"]) {
      byId<HTMLButtonElement>(id).disabled = !reviewChanges?.length;
    }
    byId<HTMLButtonElement>("undo-change").disabled = !reviewUndo.get(
      reviewKey(review),
    )?.length;
  }

  function goToChange(step: number) {
    if (!deps.getDiffEditor() || !reviewChanges?.length) return;
    const view = deps.getDiffEditor()!.getModifiedEditor();
    const count = reviewChanges.length;
    const index = changeAt(reviewChanges, view.getPosition()?.lineNumber ?? 1);
    const { modifiedStartLineNumber } =
      reviewChanges[(index + step + count) % count];
    const lineNumber = Math.max(1, modifiedStartLineNumber);
    view.setPosition({ lineNumber, column: 1 });
    view.revealLineInCenter(lineNumber);
  }

  function sendReviewedContent(content: string) {
    if (!review?.txId || !reviewScope || !deps.getActiveProjectId()) return;
    reviewChanges = undefined;
    deps.desktop.reviewDiff({
      sessionId: reviewScope.sessionId,
      txId: review.txId,
      workspaceId: deps.getActiveProjectId()!,
      content,
    });
  }

  function rejectCurrentChange() {
    if (!deps.getDiffEditor() || !review || !reviewChanges?.length) return;
    const line = deps.getDiffEditor()!.getModifiedEditor().getPosition()?.lineNumber ?? 1;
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
    if (!deps.getDiffEditor() || !review || !reviewChanges?.length) return;
    const line = deps.getDiffEditor()!.getModifiedEditor().getPosition()?.lineNumber ?? 1;
    const index = changeAt(reviewChanges, line);
    const key = reviewKey(review);
    const accepted = reviewAccepted.get(key) ?? new Set<number>();
    accepted.add(index);
    reviewAccepted.set(key, accepted);
    if (accepted.size >= reviewChanges.length) {
      reviewAccepted.delete(key);
      if (review.txId && reviewScope?.txIds.includes(review.txId) && deps.getActiveProjectId()) {
        deps.desktop.settleDiff(true, {
          sessionId: reviewScope.sessionId,
          txId: review.txId,
          workspaceId: deps.getActiveProjectId()!,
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
        option.textContent = deps.toRelative(item.filepath ?? "");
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
    const hosts = deps.hosts();
    const focused =
      hosts.editorGroupHost.contains(document.activeElement) ||
      hosts.diffHost.contains(document.activeElement) ||
      hosts.reviewBar.contains(document.activeElement);
    if (
      previous &&
      (previous.txId !== selected?.txId ||
        previous.sessionId !== selected?.sessionId)
    ) {
      saveReviewViewState();
    }
    if (selected) deps.saveActiveGroupViewState();
    review = selected;

    if (!review) {
      activeReviewModelKey = undefined;
      hosts.diffHost.hidden = true;
      hosts.reviewBar.hidden = true;
      hosts.editorGroupHost.hidden = false;
      deps.syncAllGroupViews();
      if (focused) deps.focusEditor();
      deps.renderTabs();
      return;
    }

    const state = review;
    const txId = reviewKey(state);
    const modelKey = reviewModelKey(txId);
    activeReviewModelKey = modelKey;
    const path = deps.toRelative(state.filepath ?? "");
    renderReviewTitle(state, path);
    hosts.editorGroupHost.hidden = true;
    hosts.diffHost.hidden = false;

    if (!deps.getDiffEditor()) {
      deps.setDiffEditor(deps.createDiffEditor());
      deps.getDiffEditor()!.onDidUpdateDiff(() => {
        if (!review || !deps.getDiffEditor()) return;
        reviewChanges = deps.getDiffEditor()!.getLineChanges() ?? undefined;
        renderChanges();
      });
      deps.getDiffEditor()!.getModifiedEditor().onDidChangeCursorPosition(renderChanges);
    }

    let models = reviewModels.get(modelKey);
    if (!models) {
      models = {
        original: deps.createModel(state.originalFileContent ?? "", path),
        modified: deps.createModel(state.fileContent ?? "", path),
      };
      reviewModels.set(modelKey, models);
    } else {
      const viewState = deps.getDiffEditor()!.saveViewState();
      const position = deps.getDiffEditor()!.getModifiedEditor().getPosition();
      if (models.original.getValue() !== (state.originalFileContent ?? "")) {
        models.original.setValue(state.originalFileContent ?? "");
      }
      if (models.modified.getValue() !== (state.fileContent ?? "")) {
        models.modified.setValue(state.fileContent ?? "");
      }
      deps.getDiffEditor()!.restoreViewState(viewState);
      if (position) deps.getDiffEditor()!.getModifiedEditor().setPosition(position);
    }

    const current = deps.getDiffEditor()!.getModel();
    if (
      !current ||
      current.original !== models.original ||
      current.modified !== models.modified
    ) {
      deps.getDiffEditor()!.setModel({
        original: models.original,
        modified: models.modified,
      });
      deps.getDiffEditor()!.restoreViewState(models.viewState ?? null);
    }
    byId("review-stats").replaceChildren();
    byId("review-change").textContent = "";
    reviewChanges = deps.getDiffEditor()!.getLineChanges() ?? undefined;
    renderChanges();
    if (focused) deps.getDiffEditor()!.focus();
    hosts.reviewBar.hidden = false;
    deps.getDiffEditor()!.layout();
    deps.renderTabs();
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
    else deps.renderTabs();
  }

  function closeAllReviewTabs() {
    const closed = [...reviewTabState.txIds];
    reviewTabState = closeAllReviewTabState();
    rememberReviewTabs();
    closed.forEach(disposeReviewModels);
    if (review) renderReview();
    else deps.renderTabs();
  }

  function syncReviews(scope?: ReviewState) {
    if (reviewScope?.sessionId !== scope?.sessionId) {
      saveReviewViewState();
      rememberReviewTabs();
      reviewScope = scope;
      reviewTabState = restoreReviewTabs(deps.getActiveProjectId(), scope);
      renderReview();
      return;
    }
    const next = visibleReview(reviewQueue, reviewScope, scope, review);
    reviewScope = scope;
    if (review) renderReview(next);
    else deps.renderTabs();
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
      deps.renderTabs();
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
    const path = deps.toRelative(state.filepath ?? "");
    const open = deps.getTabs().find((tab) => tab.path === path);
    if (open) reconcileReview(open, state);
    if (review) renderReview(remaining?.visible);
    else deps.renderTabs();
  }

  return {
    renderReview,
    openReviewTab,
    hideReview,
    closeReviewTab,
    closeAllReviewTabs,
    syncReviews,
    showReview,
    closeReview,
    goToChange,
    rejectCurrentChange,
    acceptCurrentChange,
    undoRejectedChange,
    getReview: () => review,
    getQueue: () => reviewQueue,
    getScope: () => reviewScope,
    getTabState: () => reviewTabState,
    setPendingOpenTxId: (txId: string) => {
      pendingOpenTxId = txId;
    },
    findPending: (txId: string) =>
      selectReview(sessionReviews(reviewQueue, reviewScope), txId) ??
      reviewQueue.find(
        (item) =>
          item.txId === txId && item.sessionId === reviewScope?.sessionId,
      ),
    resetForProject: (scope: ReviewState | undefined) => {
      reviewQueue = [];
      reviewScope = scope;
      reviewTabState = restoreReviewTabs(deps.getActiveProjectId(), scope);
    },
    saveViewState: saveReviewViewState,
    rememberTabs: rememberReviewTabs,
    pruneProject: (projectId: string) => {
      const prefix = projectId + "::";
      for (const key of [...reviewModels.keys()]) {
        if (key.startsWith(prefix)) disposeReviewModelKey(key);
      }
      for (const [key] of reviewTabsByScope) {
        if (key.startsWith(prefix)) reviewTabsByScope.delete(key);
      }
    },
    settleReview: (accept: boolean) => {
      if (
        !review?.txId ||
        !reviewScope?.txIds.includes(review.txId) ||
        !deps.getActiveProjectId()
      ) {
        return;
      }
      deps.desktop.settleDiff(accept, {
        sessionId: reviewScope.sessionId,
        txId: review.txId,
        workspaceId: deps.getActiveProjectId()!,
      });
    },
  };
}
