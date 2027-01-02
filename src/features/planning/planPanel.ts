import type { PlanPanelState } from "../../integration/hostApi.ts";
import { managedPlanId, managedPlanRelativePath } from "./planPreview.ts";

const STATUS_LABELS = {
  pending: "Pending",
  in_progress: "Running",
  completed: "Done",
  blocked: "Blocked",
} as const;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function deleteButton(path: string, disabled = false): string {
  const id = managedPlanId(path);
  if (!id) return "";
  const label = `Delete managed plan ${id}`;
  return `<button type="button" class="plan-panel-delete" data-plan-delete="${escapeHtml(path)}" aria-label="${escapeHtml(label)}" title="${disabled ? "Stop the active run before deleting this plan" : escapeHtml(label)}"${disabled ? " disabled" : ""}>Delete managed plan</button>`;
}

function retentionHtml(
  managedPlans: string[],
  currentPath: string | undefined,
): string {
  const current = currentPath
    ? managedPlanRelativePath(currentPath)
    : undefined;
  const paths = [
    ...new Set(
      managedPlans
        .map((path) => managedPlanRelativePath(path))
        .filter((path): path is string => Boolean(path) && path !== current),
    ),
  ].sort();
  if (!paths.length) return "";
  const rows = paths
    .map((path) => {
      const id = managedPlanId(path) ?? path;
      return `<li class="plan-panel-managed-row"><span class="plan-panel-managed-id" title="${escapeHtml(path)}">${escapeHtml(id)}</span><span class="plan-panel-actions"><button type="button" class="plan-panel-open" data-plan-open="${escapeHtml(path)}" aria-label="Open managed plan ${escapeHtml(id)}">Open PLAN.md</button>${deleteButton(path)}</span></li>`;
    })
    .join("");
  return `<section class="plan-panel-managed" aria-label="Managed plans"><div class="plan-panel-managed-head"><span>Managed plans</span><span class="plan-panel-managed-note">Delete only plans you no longer need. Nothing is deleted automatically.</span></div><ul class="plan-panel-managed-list">${rows}</ul></section>`;
}

/**
 * Bottom-panel rendering of the exact Plan card that used to sit at
 * the top of chat. Location only: same wording, rows, progress bar,
 * dots, status text, and actions. No plan renders an empty state.
 */
export function renderPlanPanel(
  state: PlanPanelState | undefined,
  managedPlans: string[] = [],
): string {
  if (!state || state.total === 0) {
    return `<p class="plan-panel-empty">No plan in this session yet. Ask in Plan mode and the plan progress will appear here.</p>${retentionHtml(managedPlans, undefined)}`;
  }
  const percent = (100 * state.completed) / (state.total || 1);
  const tasks = state.tasks
    .map((task, index) => {
      const review = task.checkLabel
        ? `<div class="plan-panel-review">
            <span>${escapeHtml(task.checkLabel)}</span>
            ${
              task.reviewDiff
                ? `<details><summary>Changes to the check</summary><pre>${escapeHtml(task.reviewDiff)}</pre></details>`
                : ""
            }
            <button type="button" class="plan-panel-accept" data-plan-accept="${escapeHtml(task.id)}" data-plan-snapshot="${escapeHtml(task.reviewSnapshot ?? "")}"${task.acceptDisabled ? " disabled" : ""}>Accept and complete task ${index + 1}</button>
          </div>`
        : "";
      return `<li class="plan-panel-task">
        <div class="plan-panel-row">
          <span aria-hidden="true" class="plan-panel-dot is-${task.status}"></span>
          <span class="plan-panel-title">${escapeHtml(task.title)}</span>
          <span class="plan-panel-status is-${task.status}">${STATUS_LABELS[task.status]}</span>
        </div>
        ${review}
      </li>`;
    })
    .join("");
  const managedPath = state.markdownPath
    ? managedPlanRelativePath(state.markdownPath)
    : undefined;
  const canDelete =
    state.canDeletePlan ?? (managedPath ? !state.running : false);
  return `<section class="plan-panel-card" aria-label="Plan" data-testid="plan-panel">
    <div class="plan-panel-head">
      <span class="plan-panel-count">Plan ${state.completed} of ${state.total} done</span>
      ${
        state.markdownPath
          ? `<span class="plan-panel-actions"><button type="button" class="plan-panel-open" data-plan-open="${escapeHtml(state.markdownPath)}">Open PLAN.md</button>${managedPath ? deleteButton(managedPath, !canDelete) : ""}</span>`
          : ""
      }
    </div>
    ${
      managedPath && !canDelete
        ? `<p class="plan-panel-delete-warning">Stop the active run before deleting this plan.</p>`
        : ""
    }
    <div class="plan-panel-progress" role="progressbar" aria-label="Plan progress" aria-valuemax="${state.total}" aria-valuenow="${state.completed}">
      <div style="width:${percent}%"></div>
    </div>
    <ul class="plan-panel-tasks">${tasks}</ul>
    ${state.error ? `<p class="plan-panel-error">${escapeHtml(state.error)}</p>` : ""}
    ${
      state.showAction
        ? `<button type="button" class="plan-panel-action" data-plan-start data-testid="start-plan-implementation"${state.actionDisabled ? " disabled" : ""}>${escapeHtml(state.actionLabel ?? "Start")}</button>`
        : ""
    }
    ${retentionHtml(managedPlans, state.markdownPath)}
  </section>`;
}
