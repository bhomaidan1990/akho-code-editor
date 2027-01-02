import assert from "node:assert/strict";
import test from "node:test";
import {
  isManagedPlanPath,
  managedPlanDeleteWarning,
  managedPlanId,
  managedPlanRelativePath,
  PLAN_STATUS_LABELS,
  renderPlanPreview,
} from "./planPreview.ts";

const markdown = `# Ship it
<!-- continue-plan: {"id":"p1","status":"in_progress"} -->
## Objective
Do the thing.
## Summary
Carefully.
## Original request
> Keep codeword ZEBRA-467.
## Tasks
- [ ] Waiting <!-- continue-task: {"id":"1","status":"pending"} -->
  First detail.
  Continue files: a.ts
  Continue acceptance: Evidence is cited
  Continue result: Waiting for worker
  Continue depends on: task-0
  Continue check: npm test (expected exit code 0)
- [ ] Running (in progress) <!-- continue-task: {"id":"2","status":"in_progress"} -->
- [x] Done <!-- continue-task: {"id":"3","status":"completed"} -->
- [ ] Broken <!-- continue-task: {"id":"4","status":"failed"} -->
- [ ] Stuck <!-- continue-task: {"id":"5","status":"blocked"} -->
- [ ] Later <!-- continue-task: {"id":"6","status":"skipped"} -->
## Risks and constraints
- None.
## Testing and validation
- Run tests.
`;

test("managed path is scoped to Continue plans", () => {
  assert.equal(isManagedPlanPath(".continue/plans/p1/PLAN.md"), true);
  assert.equal(isManagedPlanPath("docs/PLAN.md"), false);
  assert.equal(isManagedPlanPath("PLAN.md"), false);
  assert.equal(isManagedPlanPath(".continue/plans/p1/notes.md"), false);
});

test("approved template: header, progress, plain rows, no metadata", () => {
  const html = renderPlanPreview(markdown);
  assert.doesNotMatch(html, /continue-plan|continue-task|&lt;!--/);
  assert.doesNotMatch(html, /Continue (acceptance|result|depends|check|files):/);
  assert.match(html, /Acceptance/);
  assert.match(html, /Evidence is cited/);
  assert.match(html, /Result: Waiting for worker/);
  assert.doesNotMatch(html, /npm test|task-0/);
  assert.match(html, /Protected preview/);
  assert.match(html, /<h1>Ship it<\/h1>/);
  assert.match(html, /plan-objective">Do the thing\./);
  assert.match(html, /1 \/ 6 done/);
  assert.match(html, /aria-valuenow="1"/);
  assert.match(html, /style="width:17%"/);
  assert.match(html, /ZEBRA-467/);
  // Plain list only: no cards, pills, numbered circles, emoji, top track.
  assert.doesNotMatch(html, /plan-card|plan-pill|plan-track|<ol/);
  assert.doesNotMatch(html, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  for (const [status, label] of Object.entries(PLAN_STATUS_LABELS)) {
    assert.match(html, new RegExp(`data-status="${status}"`));
    assert.match(html, new RegExp(`plan-status-text">${label}</span>`));
  }
  // Side line rail and small circle per row, validation row pending.
  assert.equal((html.match(/plan-rail/g) ?? []).length, 7);
  assert.equal((html.match(/plan-dot/g) ?? []).length, 7);
  assert.match(
    html,
    /is-validation" data-status="pending"[\s\S]*?Validation[\s\S]*?Pending/,
  );
});

test("validation reads Done once the plan completed", () => {
  const html = renderPlanPreview(
    markdown.replace('"status":"in_progress"', '"status":"completed"'),
  );
  assert.match(
    html,
    /is-validation" data-status="completed"[\s\S]*?Validation[\s\S]*?Done/,
  );
});

test("progress counts completed tasks only, long and many tasks render", () => {
  const many = [
    "# Long",
    '<!-- continue-plan: {"id":"p","status":"approved"} -->',
    "## Objective",
    "Objective.",
    "## Tasks",
    ...Array.from({ length: 40 }, (_, i) =>
      i < 10
        ? `- [x] Task ${i} ${"with a very long title ".repeat(6)}<!-- continue-task: {"id":"${i}","status":"completed"} -->`
        : `- [ ] Task ${i} <!-- continue-task: {"id":"${i}","status":"pending"} -->`,
    ),
  ].join("\n");
  const html = renderPlanPreview(many);
  assert.match(html, /10 \/ 40 done/);
  assert.match(html, /style="width:25%"/);
  assert.equal((html.match(/data-status=/g) ?? []).length, 41);
});

test("live rerender changes status, side line class, and progress", () => {
  const before = renderPlanPreview(markdown);
  const after = renderPlanPreview(
    markdown.replace('"status":"pending"', '"status":"completed"'),
  );
  assert.match(before, /1 \/ 6 done/);
  assert.match(after, /2 \/ 6 done/);
  assert.match(after, /plan-task is-completed" data-status="completed"/);
});

test("empty internal meta and section internal lines stay hidden", () => {
  const html = renderPlanPreview(`# Clean
<!-- continue-plan: {"id":"p2","status":"draft"} -->
## Objective
Ship cleanly.
Continue check: secret-command
## Summary
Continue depends on: task-9
Visible summary.
## Tasks
- [ ] Only task <!-- continue-task: {"id":"1","status":"pending"} -->
  Continue acceptance:
  Continue result:
  Continue files:
  Continue check: secret-command
`);
  assert.doesNotMatch(html, /Continue|secret-command|task-9/);
  assert.doesNotMatch(html, /Acceptance|Result:|Files:/);
  assert.match(html, /Visible summary/);
  assert.match(html, /Only task/);
});


test("human delete action only for managed plans, active warning clear", () => {
  assert.equal(managedPlanId(".continue/plans/p1/PLAN.md"), "p1");
  assert.equal(managedPlanId("docs/PLAN.md"), undefined);
  assert.equal(managedPlanDeleteWarning("docs/PLAN.md"), undefined);
  assert.match(
    managedPlanDeleteWarning(".continue/plans/p1/PLAN.md") ?? "",
    /Delete managed plan p1/,
  );
  assert.match(
    managedPlanDeleteWarning(".continue/plans/p1/PLAN.md", {
      active: true,
      running: true,
    }) ?? "",
    /active plan.*run is in progress/i,
  );
  const html = renderPlanPreview(markdown, {
    path: ".continue/plans/p1/PLAN.md",
    active: true,
    running: true,
  });
  assert.match(html, /data-plan-delete="\.continue\/plans\/p1\/PLAN\.md"/);
  assert.match(html, /aria-label="Delete managed plan p1"/);
  assert.doesNotMatch(renderPlanPreview(markdown), /data-plan-delete/);
  assert.doesNotMatch(
    renderPlanPreview(markdown, { path: "docs/PLAN.md" }),
    /data-plan-delete/,
  );
});

test("absolute managed plan paths normalize to workspace relative", () => {
  assert.equal(
    managedPlanRelativePath("/workspace/.continue/plans/p1/PLAN.md"),
    ".continue/plans/p1/PLAN.md",
  );
  assert.equal(
    managedPlanRelativePath("/host/home/user/project/.continue/plans/p-2/PLAN.md"),
    ".continue/plans/p-2/PLAN.md",
  );
  assert.equal(managedPlanRelativePath("docs/PLAN.md"), undefined);
});
