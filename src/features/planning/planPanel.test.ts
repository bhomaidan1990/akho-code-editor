import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { renderPlanPanel } from "./planPanel.ts";

test("bottom panel Plan card keeps exact wording rows and actions", () => {
  const html = renderPlanPanel({
    sessionId: "s1",
    completed: 1,
    total: 3,
    markdownPath: ".continue/plans/p1/PLAN.md",
    showAction: true,
    actionLabel: "Start",
    tasks: [
      { id: "1", title: "Rename <port>", status: "completed" },
      { id: "2", title: "Verify", status: "in_progress" },
      { id: "3", title: "Document", status: "pending" },
    ],
  });
  assert.match(html, /Plan 1 of 3 done/);
  assert.match(html, /Open PLAN\.md/);
  assert.match(html, /aria-valuenow="1"/);
  assert.match(html, /Rename &lt;port&gt;/);
  assert.match(html, />Done</);
  assert.match(html, />Running</);
  assert.match(html, />Pending</);
  assert.match(html, /data-plan-start/);
  assert.doesNotMatch(html, /Implementation Plan|Edit plan|planning chat/);
});

test("no plan renders empty state, live rerender updates progress", () => {
  assert.match(renderPlanPanel(undefined), /No plan in this session yet/);
  const before = renderPlanPanel({
    sessionId: "s1",
    completed: 0,
    total: 1,
    showAction: false,
    tasks: [{ id: "1", title: "Task", status: "pending" }],
  });
  const after = renderPlanPanel({
    sessionId: "s1",
    completed: 1,
    total: 1,
    showAction: false,
    tasks: [{ id: "1", title: "Task", status: "completed" }],
  });
  assert.match(before, /Plan 0 of 1 done/);
  assert.match(after, /Plan 1 of 1 done/);
  assert.match(after, /is-completed/);
});

test("bottom panel delete beside open only for managed plan, retention explicit", () => {
  const html = renderPlanPanel(
    {
      sessionId: "s1",
      completed: 4,
      total: 4,
      markdownPath: ".continue/plans/p1/PLAN.md",
      showAction: false,
      running: true,
      canDeletePlan: false,
      tasks: [{ id: "1", title: "Done", status: "completed" }],
    },
    [
      ".continue/plans/p1/PLAN.md",
      ".continue/plans/old-2/PLAN.md",
      "docs/PLAN.md",
    ],
  );
  assert.match(
    html,
    /data-plan-open="\.continue\/plans\/p1\/PLAN\.md"[^>]*>Open PLAN\.md</,
  );
  assert.match(
    html,
    /data-plan-delete="\.continue\/plans\/p1\/PLAN\.md"[^>]*aria-label="Delete managed plan p1"[^>]*>Delete managed plan</,
  );
  assert.ok(
    html.indexOf("Open PLAN.md") < html.indexOf("Delete managed plan"),
    "delete sits beside open in the head actions",
  );
  assert.match(html, /Managed plans/);
  assert.match(html, /Nothing is deleted automatically/);
  assert.match(html, /data-plan-delete="\.continue\/plans\/old-2\/PLAN\.md"/);
  assert.match(html, /aria-label="Delete managed plan old-2"/);
  assert.doesNotMatch(html, /data-plan-delete="docs\/PLAN\.md"/);
  assert.match(html, /Stop the active run before deleting this plan/);
  assert.match(
    html,
    /data-plan-delete="\.continue\/plans\/p1\/PLAN\.md"[^>]*disabled/,
  );
  const deletable = renderPlanPanel({
    sessionId: "s1",
    completed: 4,
    total: 4,
    markdownPath: "/workspace/.continue/plans/p1/PLAN.md",
    showAction: false,
    canDeletePlan: true,
    tasks: [{ id: "1", title: "Done", status: "completed" }],
  });
  assert.match(deletable, /aria-label="Delete managed plan p1"/);
  assert.doesNotMatch(deletable, /data-plan-delete="[^"]*"[^>]*disabled/);
  const unmanaged = renderPlanPanel({
    sessionId: "s1",
    completed: 0,
    total: 1,
    markdownPath: "docs/PLAN.md",
    showAction: false,
    tasks: [{ id: "1", title: "Task", status: "pending" }],
  });
  assert.match(unmanaged, /Open PLAN\.md/);
  assert.doesNotMatch(unmanaged, /data-plan-delete/);
});

test("retention list shows with no current plan, workbench wires open and delete", () => {
  const html = renderPlanPanel(undefined, [".continue/plans/old-1/PLAN.md"]);
  assert.match(html, /No plan in this session yet/);
  assert.match(html, /data-plan-open="\.continue\/plans\/old-1\/PLAN\.md"/);
  assert.match(html, /data-plan-delete="\.continue\/plans\/old-1\/PLAN\.md"/);
  const workbench = readFileSync(
    new URL("../../workbench.ts", import.meta.url),
    "utf8",
  );
  const planning = readFileSync(
    new URL("./planning.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    planning,
    /querySelectorAll<HTMLButtonElement>\(\s*"\[data-plan-open\]"/,
  );
  assert.match(
    planning,
    /querySelectorAll<HTMLButtonElement>\(\s*"\[data-plan-delete\]"/,
  );
  assert.match(workbench, /editorTabs\.openManagedPlan/);
  assert.match(readFileSync(new URL("../editor/editorTabs.ts", import.meta.url), "utf8"), /ensureEditorVisible/);
  assert.match(readFileSync(new URL("../editor/editorTabs.ts", import.meta.url), "utf8"), /Could not open PLAN\.md/);
  assert.match(readFileSync(new URL("./planning.ts", import.meta.url), "utf8"), /refreshManagedPlans/);
  const explorer = readFileSync(
    new URL("../workspace/explorer.ts", import.meta.url),
    "utf8",
  );
  assert.match(explorer, /desktop\/planAction"[\s\S]*action: "delete"/);
  assert.match(explorer, /managedPlanRelativePath/);
});
