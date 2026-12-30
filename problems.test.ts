import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addProblem, matchProblemsInText, problemCounts, replaceProblemsBySource, toolStatusProblems, ansiSegments, logSegments } from "./problems.ts";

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


describe("panel colors", () => {
  it("renders ANSI SGR as safe colored segments", () => {
    const segments = ansiSegments("\x1b[1;32muser@host\x1b[0m:\x1b[34m/home/belal\x1b[0m \x1b[38;5;208mbranch\x1b[0m");
    assert.deepEqual(segments.map((s) => [s.text, s.className]), [
      ["user@host", "ansi-bold ansi-fg-green"],
      [":", ""],
      ["/home/belal", "ansi-fg-blue"],
      [" ", ""],
      ["branch", ""],
    ]);
    assert.match(segments[4].style ?? "", /color:rgb/);
  });

  it("colors log severity source path and time without changing text", () => {
    const line = "2026-12-30T20:50:00Z ERROR [CodeReview] failed /home/belal/app.ts:12:3";
    const segments = logSegments(line);
    assert.equal(segments.map((s) => s.text).join(""), line);
    assert.deepEqual(segments.filter((s) => s.className).map((s) => s.className), [
      "log-time", "log-error", "log-source", "log-path",
    ]);
  });
});
