import type * as monaco from "monaco-editor/editor";
import type {
  GitFileChange,
  GitRequest,
  GitResult,
  GitState,
  HostApi,
} from "../../integration/hostApi.ts";
import { byId } from "../shared/dom.ts";
import { gitBadgeCount, refreshedGitDiff, renderGitPanel } from "./gitPanel.ts";

export interface GitDeps {
  desktop: HostApi;
  getActiveProjectId: () => string | null;
  syncChatBounds: () => void;
  deleteManagedPlan: (path: string) => Promise<void>;
  createDiffModel: (text: string, path: string) => monaco.editor.ITextModel;
  showDiffModels: (models: {
    original: monaco.editor.ITextModel;
    modified: monaco.editor.ITextModel;
  }) => void;
  closeDiffSurface: () => void;
}

export function createGitWiring(deps: GitDeps) {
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
        deleteManagedPlan: deps.deleteManagedPlan,
      },
    );
    deps.syncChatBounds();
  }

  async function refreshGit() {
    if (!deps.getActiveProjectId() || gitBusy) return;
    const projectId = deps.getActiveProjectId();
    gitBusy = true;
    renderGit();
    try {
      const result = await deps.desktop.git({ action: "state" });
      if (projectId !== deps.getActiveProjectId()) return;
      gitState = result.state;
      gitMessage = result.ok ? "" : (result.message ?? "");
    } catch (error) {
      if (projectId !== deps.getActiveProjectId()) return;
      gitMessage = error instanceof Error ? error.message : String(error);
    } finally {
      if (projectId === deps.getActiveProjectId()) {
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
      const result = await deps.desktop.git(request);
      if (result.state) gitState = result.state;
      if (result.commitDiff) gitCommitText = result.commitDiff.text;
      gitMessage = result.ok
        ? (result.message ?? "")
        : (result.message ?? "git command failed");
      if (result.ok && gitDiff && request.action !== "commitDiff") {
        const refreshed = await deps.desktop.git({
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
    gitModels?.original.dispose();
    gitModels?.modified.dispose();
    gitModels = {
      original: deps.createDiffModel(gitDiff.original, gitDiff.path),
      modified: deps.createDiffModel(gitDiff.modified, gitDiff.path),
    };
    deps.showDiffModels(gitModels);
  }

  async function openGitDiff(file: GitFileChange, staged: boolean) {
    if (gitBusy) return;
    gitBusy = true;
    renderGit();
    try {
      const result = await deps.desktop.git({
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
    deps.closeDiffSurface();
    renderGit();
  }
  return {
    renderGit,
    refreshGit,
    scheduleGitRefresh,
    closeGitDiff,
    setVisible: (visible: boolean) => {
      gitVisible = visible;
    },
    isVisible: () => gitVisible,
    resetGit: () => {
      gitState = undefined;
      gitDiff = undefined;
      gitCommitText = undefined;
      gitBusy = false;
      gitMessage = "";
    },
  };
}
