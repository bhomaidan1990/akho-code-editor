import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addProblem, matchProblemsInText, problemCounts, replaceProblemsBySource, toolStatusProblems } from "./problems.ts";

describe("problems", () => {
  it("matches tsc and lint output with file and line", () => {
    const matched = matchProblemsInText(
      [
        "src/a.ts(3,7): error TS2322: Type string is not assignable to number",
        "src/b.ts:10:2: warning Unexpected any",
        "ordinary output",
      ].join("\n"),
    );
    assert.equal(matched.length, 2);
    assert.equal(matched[0].source, "Type");
    assert.equal(matched[0].file, "src/a.ts");
    assert.equal(matched[0].line, 3);
    assert.equal(matched[0].column, 7);
    assert.equal(matched[1].source, "Lint");
    assert.equal(matched[1].severity, "warning");
    assert.equal(matched[1].line, 10);
  });

  it("tool status becomes Problems entries and replaces by source", () => {
    const next = toolStatusProblems({
      codeReview: { state: "indexing", detail: "indexing ws" },
      github: { state: "error", detail: "run gh auth login" },
    });
    assert.deepEqual(next.map((p) => [p.source, p.severity]), [
      ["CodeReview", "warning"],
      ["GitHubMCP", "error"],
    ]);
    const replaced = replaceProblemsBySource(
      [{ source: "CodeReview", severity: "info", message: "old" }, { source: "Lint", severity: "error", message: "keep" }],
      ["CodeReview", "GitHubMCP"],
      next,
    );
    assert.equal(replaced.length, 3);
    assert.ok(replaced.some((p) => p.message === "keep"));
  });

  it("info tool status is not an actionable problem and message is not duplicated", () => {
    const next = toolStatusProblems({
      codeReview: { state: "ready", detail: "code-review-graph ready for ws" },
      github: { state: "ready", detail: "GitHub MCP auth ready" },
    });
    assert.deepEqual(next.map((p) => p.message), [
      "code-review-graph ready for ws",
      "GitHub MCP auth ready",
    ]);
    assert.deepEqual(problemCounts(next), {
      errors: 0,
      warnings: 0,
      info: 2,
      actionable: 0,
    });
  });

  it("dedupes rapid duplicate diagnostics", () => {
    const problem = {
      source: "Console",
      severity: "error" as const,
      message: "boom",
    };
    const once = addProblem([], problem, 1000);
    assert.equal(addProblem(once, problem, 2000), once);
    assert.equal(addProblem(once, problem, 9000).length, 1);
  });
});
