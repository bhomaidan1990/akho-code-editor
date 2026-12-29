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
    assert.ok(index.includes(entry.domAnchor), entry.domAnchor);
    for (const check of entry.codeChecks)
      assert.ok(index.includes(check), check);
    assert.equal(entry.viewport.width, 1440);
    assert.equal(entry.viewport.height, 920);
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
