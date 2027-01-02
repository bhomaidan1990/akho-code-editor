import type { HostApi, PlanPanelState } from "../../integration/hostApi.ts";
import { byId } from "../shared/dom.ts";
import { renderPlanPanel } from "./planPanel.ts";
import {
  isManagedPlanPath,
  managedPlanRelativePath,
} from "./planPreview.ts";
import type { Tab } from "../review/review.ts";

export function managedPlanCandidates(
  entries: { name: string; isDir: boolean }[],
): string[] {
  return entries
    .filter(
      (entry) =>
        entry.isDir &&
        !entry.name.includes("/") &&
        !entry.name.includes("\\"),
    )
    .map((entry) => `.continue/plans/${entry.name}/PLAN.md`)
    .filter(isManagedPlanPath);
}

export interface PlanningDeps {
  desktop: HostApi;
  getActiveProjectId: () => string | null;
  openManagedPlan: (path: string) => Promise<void>;
  deleteManagedPlan: (path: string) => Promise<void>;
  openTabForPath: (path: string) => Tab | undefined;
  closeTabEverywhere: (tab: Tab) => Promise<void>;
}

export function createPlanning(deps: PlanningDeps) {
  let planPanelState: PlanPanelState | undefined;
  let lastPlanMarkdownPath: string | undefined;
  let managedPlanPaths: string[] = [];
  let managedPlansProjectId: string | null | undefined;
  let managedPlansLoading = false;

  async function closeDeletedPlanTab(path: string) {
    const relative = managedPlanRelativePath(path);
    if (!relative) return;
    const tab = deps.openTabForPath(relative);
    if (!tab?.planPreview) return;
    try {
      await deps.desktop.read(relative);
    } catch {
      await deps.closeTabEverywhere(tab);
    }
  }

  async function refreshManagedPlans(force = false) {
    const projectId = deps.getActiveProjectId();
    if (!projectId) {
      managedPlanPaths = [];
      managedPlansProjectId = null;
      return;
    }
    if (managedPlansLoading) return;
    if (!force && managedPlansProjectId === projectId) return;
    managedPlansLoading = true;
    try {
      const entries = await deps.desktop.list(".continue/plans");
      const candidates = managedPlanCandidates(entries);
      const existing = await Promise.all(
        candidates.map(async (candidate) => {
          const dir = candidate.slice(0, -"/PLAN.md".length);
          const files = await deps.desktop.list(dir).catch(() => []);
          return files.some((entry) => !entry.isDir && entry.name === "PLAN.md")
            ? candidate
            : undefined;
        }),
      );
      if (projectId !== deps.getActiveProjectId()) return;
      managedPlanPaths = existing
        .filter((path): path is string => Boolean(path))
        .sort();
      managedPlansProjectId = projectId;
    } catch {
      if (projectId !== deps.getActiveProjectId()) return;
      managedPlanPaths = [];
      managedPlansProjectId = projectId;
    } finally {
      managedPlansLoading = false;
      if (projectId === deps.getActiveProjectId()) {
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
      managedPlansProjectId === deps.getActiveProjectId() ? managedPlanPaths : [];
    body.innerHTML = renderPlanPanel(state, managedPlans);
    for (const open of body.querySelectorAll<HTMLButtonElement>(
      "[data-plan-open]",
    )) {
      open.onclick = () => void deps.openManagedPlan(open.dataset.planOpen ?? "");
    }
    for (const remove of body.querySelectorAll<HTMLButtonElement>(
      "[data-plan-delete]",
    )) {
      remove.onclick = () =>
        void deps.deleteManagedPlan(remove.dataset.planDelete ?? "");
    }
    const start = body.querySelector<HTMLButtonElement>("[data-plan-start]");
    if (start && state) {
      start.onclick = () =>
        deps.desktop.sendToChat("desktop/planAction", {
          sessionId: state.sessionId,
          action: "start",
        });
    }
    for (const accept of body.querySelectorAll<HTMLButtonElement>(
      "[data-plan-accept]",
    )) {
      accept.onclick = () => {
        if (!state) return;
        deps.desktop.sendToChat("desktop/planAction", {
          sessionId: state.sessionId,
          action: "acceptReview",
          taskId: accept.dataset.planAccept,
          snapshot: accept.dataset.planSnapshot || undefined,
        });
      };
    }
  }
  return {
    syncPlanPanel,
    refreshManagedPlans,
    getState: () => planPanelState,
    isRunning: () => planPanelState?.running === true,
    removeManagedPath: (path: string) => {
      managedPlanPaths = managedPlanPaths.filter((item) => item !== path);
    },
  };
}
