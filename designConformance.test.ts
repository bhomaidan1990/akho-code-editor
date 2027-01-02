import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { completionEndColumn } from "./src/features/editor/autocomplete.ts";
import { renderPlanPanel } from "./src/features/planning/planPanel.ts";

const registry = JSON.parse(readFileSync("design/registry.json", "utf8"));
const index = readFileSync("index.html", "utf8");
const workbench = readFileSync("src/workbench.ts", "utf8");
const css = readdirSync("styles")
  .filter((name) => name.endsWith(".css"))
  .sort()
  .map((name) => readFileSync("styles/" + name, "utf8"))
  .join("");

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
  assert.ok(readFileSync("src/features/review/reviewWiring.ts", "utf8").includes("visibleReview"));
});

test("editor.empty.mcpNotice notice wiring exists", () => {
  assert.ok(readFileSync("src/features/settings/settingsPanel.ts", "utf8").includes("McpNoticeStore"));
  assert.ok(readFileSync("src/features/shared/gentle.ts", "utf8").includes("noticeGentle"));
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
  assert.ok(readFileSync("src/features/editor/editorTabs.ts", "utf8").includes("view.binaryName.textContent = binary.path"));
  assert.ok(readFileSync("src/features/editor/editorTabs.ts", "utf8").includes("tab.binary"));
  assert.equal(completionEndColumn("a + b", "return ", 8), 8);
});

test("editor.git.sourceControl proposal mapping and deferred transitions", () => {
  const entry = registry.entries.find(
    (e: any) => e.designId === "editor.git.sourceControl",
  );
  assert.ok(entry);
  assert.equal(entry.classification, "proposed");
  assert.deepEqual(entry.components, [
    "src/features/git/gitPanel.ts",
    "src/features/git/gitWiring.ts",
    "src/integration/operations.ts",
  ]);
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
  const gitPanel = readFileSync("src/features/git/gitPanel.ts", "utf8");
  assert.ok(gitPanel.includes("renderGitPanel"));
  assert.ok(
    [
      "src/integration/hostApi.ts",
      ...readdirSync("src/integration")
        .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
        .map((name) => "src/integration/" + name),
    ].some((name) => readFileSync(name, "utf8").includes("deferred (501)")),
  );
});

test("editor.welcome.emptyOffline landmark, empty and offline states", () => {
  assert.ok(index.includes('<main id="welcome">'));
  assert.ok(readFileSync("src/features/workspace/workspace.ts", "utf8").includes("Folders you open appear here."));
  assert.ok(readFileSync("src/features/settings/settingsPanel.ts", "utf8").includes("No model server models discovered yet"));
  assert.ok(readFileSync("src/features/settings/settingsPanel.ts", "utf8").includes("Open model servers"));
  assert.ok(css.includes("background: var(--primary);"));
  assert.ok(css.includes("--primary: #128663;"));
});

test("editor.welcome.recentOnline recent, connected and attention states", () => {
  assert.ok(readFileSync("src/features/workspace/workspace.ts", "utf8").includes("Remove ${entry.name} from list"));
  assert.ok(
    readFileSync("src/features/settings/settingsPanel.ts", "utf8").includes(
      "Discovered model servers. Pick a model in the chat composer.",
    ),
  );
  assert.ok(workbench.includes('hint.classList.add("attention")'));
});

test("editor.shell.emptyPanelClosed empty editor and closed panel", () => {
  assert.ok(index.includes('<h1 class="visually-hidden">Code editor</h1>'));
  assert.ok(index.includes("Start working"));
  assert.ok(index.includes('id="chat-frame" title="Akho chat"'));
  assert.ok(index.includes('data-panel="terminal"'));
  assert.ok(index.includes('aria-selected="false"'));
});

test("editor.shell.terminalPanel raw PTY terminal", () => {
  assert.ok(index.includes("id=\"terminal-panes\""));
  assert.ok(index.includes("New terminal"));
  assert.ok(index.includes("Kill terminal"));
  assert.ok(readFileSync("src/features/terminal/terminalPanel.ts", "utf8").includes("terminalCreate"));
});

test("editor.shell.logsPanel empty logs with copy and save", () => {
  assert.ok(index.includes('id="logs-copy"'));
  assert.ok(index.includes('id="logs-save"'));
  assert.ok(index.includes('aria-label="Logs"'));
  assert.ok(readFileSync("src/features/diagnostics/diagnostics.ts", "utf8").includes("No log entries yet."));
});

test("welcome and shell boards record menubar as skipped Electron chrome", () => {
  for (const designId of [
    "editor.welcome.emptyOffline",
    "editor.welcome.recentOnline",
    "editor.shell.emptyPanelClosed",
    "editor.shell.terminalPanel",
    "editor.shell.logsPanel",
  ]) {
    const entry = registry.entries.find((e: any) => e.designId === designId);
    assert.ok(entry, designId);
    assert.equal(entry.classification, "as-built/reference");
    const menubar = entry.transitions.find((t: any) => t.trigger === "menubar");
    assert.equal(menubar.status, "SKIPPED", designId);
    assert.match(menubar.reason, /Dropped Electron chrome/);
  }
});

test("snapshot update guard rejects app screenshot and unapproved target", () => {
  const runValidator = (mutate: (copy: any) => void) => {
    const copy = JSON.parse(JSON.stringify(registry));
    mutate(copy);
    const path = join(
      mkdtempSync(join(tmpdir(), "design-guard-")),
      "registry.json",
    );
    writeFileSync(path, JSON.stringify(copy));
    try {
      execFileSync("node", ["scripts/check-design-conformance.mjs", path], {
        encoding: "utf8",
      });
      return "";
    } catch (error: any) {
      return String(error.stdout ?? "") + String(error.stderr ?? "");
    }
  };
  assert.match(
    runValidator((copy) => {
      copy.entries[0].referenceSource = "app-screenshot";
    }),
    /referenceSource must be penpot-export/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries[0].classification = "approved-target";
    }),
    /approved-target without approvedAt and approvedBy/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries[0].referenceSha256 = "0".repeat(64);
    }),
    /source fingerprint != reference sha256/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries[0].component = "missing.ts";
    }),
    /missing component/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries[0].states = [];
    }),
    /missing required states/,
  );
  assert.match(
    runValidator((copy) => {
      delete copy.entries[0].penpot.pageId;
    }),
    /missing Penpot file\/page\/board provenance/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries[0].referenceStatus = "stale";
    }),
    /reference is stale/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries[1].designId = copy.entries[0].designId;
    }),
    /duplicate designId/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries[0].viewport.width = 800;
    }),
    /!= viewport/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries = copy.entries.slice(1);
    }),
    /required design target editor\.tabs\.reviewMonaco/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries[0].penpot.fileRevision = 88;
    }),
    /stale Penpot revision 88/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries[0].required = false;
    }),
    /optional design target without optionalReason|canonical drift/,
  );
  assert.match(
    runValidator((copy) => {
      copy.entries[0].status = "skipped";
      copy.entries[0].skipReason = "x";
    }),
    /required design target must be mapped/,
  );
});

test("canonical registry copy is pinned to frontend source hash", () => {
  const copy = JSON.parse(
    readFileSync("design/canonical-registry.json", "utf8"),
  );
  assert.equal(copy.source.repo, "bhomaidan1990/akho-frontend");
  assert.equal(copy.source.path, "design/registry.json");
  assert.match(copy.source.canonicalHash, /^[0-9a-f]{64}$/);
  assert.equal(registry.owner, "akho-code-editor");
  assert.equal(registry.schemaVersion, 1);
  assert.equal(copy.canonical.inventory.length, 67);
  assert.equal(copy.canonical.penpot.fileRevision, 90);
  assert.ok(registry.entries.every((e: any) => e.required === true));
});
