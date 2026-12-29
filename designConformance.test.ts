import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { completionEndColumn } from "./autocomplete.ts";
import { renderPlanPanel } from "./planPanel.ts";

const registry = JSON.parse(readFileSync("design/registry.json", "utf8"));
const index = readFileSync("index.html", "utf8");
const workbench = readFileSync("workbench.ts", "utf8");

for (const entry of registry.entries) {
  test(`design mapping ${entry.designId}`, () => {
    const source = (entry.components ?? [entry.component])
      .map((component: string) => readFileSync(component, "utf8"))
      .join("\n");
    assert.ok(source.includes(entry.domAnchor), entry.domAnchor);
    for (const check of entry.codeChecks)
      assert.ok(source.includes(check), check);
    assert.ok(entry.viewport.width > 0);
    assert.ok(entry.viewport.height > 0);
  });
}

test("editor.tabs.reviewMonaco review wiring exists", () => {
  assert.ok(workbench.includes("reviewBar"));
  assert.ok(workbench.includes("visibleReview"));
});

test("editor.empty.mcpNotice notice wiring exists", () => {
  assert.ok(workbench.includes("McpNoticeStore"));
  assert.ok(workbench.includes("noticeGentle"));
});

test("editor.planExecution.panel renders task states", () => {
  const html = renderPlanPanel({
    sessionId: "s1",
    completed: 1,
    total: 2,
    showAction: false,
    tasks: [
      { id: "1", title: "Done task", status: "completed" },
      { id: "2", title: "Next task", status: "pending" },
    ],
  });
  assert.match(html, /Done task/);
  assert.match(html, /Next task/);
});

test("editor.extras.previewAutocompleteBinary binary placeholder wiring", () => {
  assert.ok(index.includes('id="binary-preview" hidden role="status"'));
  assert.ok(workbench.includes("view.binaryName.textContent = binary.path"));
  assert.ok(workbench.includes("tab.binary"));
  assert.equal(completionEndColumn("a + b", "return ", 8), 8);
});

test("editor.git.sourceControl proposal mapping and deferred transitions", () => {
  const entry = registry.entries.find(
    (e: any) => e.designId === "editor.git.sourceControl",
  );
  assert.ok(entry);
  assert.equal(entry.classification, "proposed");
  assert.deepEqual(entry.components, ["gitPanel.ts", "hostApi.ts"]);
  assert.deepEqual(entry.viewport, { height: 900, width: 1536 });
  const byTrigger = Object.fromEntries(
    entry.transitions.map((t: any) => [t.trigger, t.status]),
  );
  for (const trigger of ["state", "stage", "diff", "commit"])
    assert.equal(byTrigger[trigger], "PASS", trigger);
  for (const trigger of [
    "discard",
    "fetch",
    "pull",
    "push",
    "stash",
    "blame",
    "merge",
    "rebase",
  ])
    assert.equal(byTrigger[trigger], "SKIPPED", trigger);
  const gitPanel = readFileSync("gitPanel.ts", "utf8");
  assert.ok(gitPanel.includes("renderGitPanel"));
  assert.ok(readFileSync("hostApi.ts", "utf8").includes("deferred (501)"));
});
