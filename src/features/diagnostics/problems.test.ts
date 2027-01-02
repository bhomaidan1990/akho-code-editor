import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addProblem, matchProblemsInText, problemCounts, replaceProblemsBySource, toolStatusProblems, ansiSegments, logSegments, parseLogEntries, filterLogEntries, logSources, formatLogEntries } from "./problems.ts";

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


describe("logs panel entries", () => {
  const text = [
    '{"level":"warn","event":"decomposition.plan.invalid","source":"planner","reason":"missing tasks"}',
    '{"level":"warn","event":"decomposition.plan.invalid","source":"planner","reason":"missing tasks"}',
    '{"level":50,"event":"engine.failed","msg":"boom"}',
    "2027-01-01T10:00:00Z INFO [engine] ready",
    "2027-01-01T10:00:01Z DEBUG [engine] tick",
    "plain status line",
  ].join("\n");
  it("parses JSON and plain lines, dedupes adjacent repeats with count", () => {
    const entries = parseLogEntries(text);
    assert.equal(entries.length, 5);
    assert.deepEqual(
      [entries[0].severity, entries[0].source, entries[0].count],
      ["warning", "planner", 2],
    );
    assert.match(entries[0].summary, /decomposition\.plan\.invalid/);
    assert.doesNotMatch(entries[0].summary, /^\{/);
    assert.equal(entries[1].severity, "error");
    assert.equal(entries[1].source, "engine");
    assert.equal(entries[2].severity, "info");
    assert.equal(entries[2].summary, "ready");
    assert.equal(entries[3].severity, "debug");
    assert.deepEqual(logSources(entries), ["planner", "engine", "app"]);
  });
  it("filters by search severity and source, formats filtered raw truthfully", () => {
    const entries = parseLogEntries(text);
    assert.equal(filterLogEntries(entries, { query: "invalid" }).length, 1);
    assert.equal(filterLogEntries(entries, { severity: "error" }).length, 1);
    assert.equal(filterLogEntries(entries, { source: "engine" }).length, 3);
    assert.equal(
      filterLogEntries(entries, { severity: "info", source: "planner" }).length,
      0,
    );
    const formatted = formatLogEntries(filterLogEntries(entries, { query: "invalid" }));
    assert.match(formatted, /decomposition\.plan\.invalid/);
    assert.match(formatted, /repeated 2 times/);
    assert.doesNotMatch(formatted, /boom/);
  });
  it("keeps stack continuation as detail of previous entry", () => {
    const entries = parseLogEntries("ERROR [app] failed\n  at run (a.ts:1:1)");
    assert.equal(entries.length, 1);
    assert.match(entries[0].detail ?? "", /at run/);
  });
});
