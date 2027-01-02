import type { HostApi } from "../../integration/hostApi.ts";
import { byId, element } from "../shared/dom.ts";
import {
  addProblem,
  filterLogEntries,
  formatLogEntries,
  logSegments,
  logSources,
  matchProblemsInText,
  parseLogEntries,
  problemCounts,
  replaceProblemsBySource,
  toolStatusProblems,
  type LogEntry,
  type LogSeverity,
  type ProblemDiagnostic,
} from "./problems.ts";

export function visibleLogText(raw: string, cleared: string | null): string {
  if (cleared === null) return raw;
  return raw.startsWith(cleared) ? raw.slice(cleared.length) : raw;
}

export interface DiagnosticsDeps {
  desktop: HostApi;
  closeOverlays: () => void;
  showPanel: (panel: "logs") => void;
  isPanelOpen: (panel: "logs" | "problems") => boolean;
  noticeGentle: (message: string) => void;
  collectMarkerProblems: () => ProblemDiagnostic[];
  openProblemFile: (
    file: string,
    line?: number,
    column?: number,
  ) => Promise<void>;
  onMarkersChanged: (listener: () => void) => void;
}

export function createDiagnostics(deps: DiagnosticsDeps) {
  function showLogs() {
    deps.closeOverlays();
    deps.showPanel("logs");
  }

  let logsRawText = "";
  let logsClearedText: string | null = null;
  let logsPaused = false;
  let logsFiltered: LogEntry[] = [];

  function currentVisibleLogText(): string {
    return visibleLogText(logsRawText, logsClearedText);
  }

  function renderLogs(scrollToEnd = false) {
    const output = byId<HTMLDivElement>("logs-output");
    const atEnd =
      scrollToEnd ||
      output.scrollTop + output.clientHeight >= output.scrollHeight - 40;
    const entries = parseLogEntries(currentVisibleLogText());
    const sourceSelect = byId<HTMLSelectElement>("logs-source");
    const sources = logSources(entries);
    const sourceKey = sources.join("\n");
    if (sourceSelect.dataset.sources !== sourceKey) {
      const selected = sourceSelect.value || "all";
      sourceSelect.dataset.sources = sourceKey;
      sourceSelect.replaceChildren(
        ...["all", ...sources].map((source) => {
          const option = document.createElement("option");
          option.value = source;
          option.textContent = source === "all" ? "All sources" : source;
          return option;
        }),
      );
      sourceSelect.value = sources.includes(selected) ? selected : "all";
    }
    logsFiltered = filterLogEntries(entries, {
      query: byId<HTMLInputElement>("logs-search").value,
      severity: byId<HTMLSelectElement>("logs-severity").value as
        | LogSeverity
        | "all",
      source: sourceSelect.value,
    });
    const notes = [
      logsPaused ? "paused" : "",
      logsClearedText !== null ? "cleared entries hidden" : "",
    ].filter(Boolean);
    byId("logs-count").textContent =
      `${logsFiltered.length} of ${entries.length} entries` +
      (notes.length ? ` (${notes.join(", ")})` : "");
    if (!logsFiltered.length) {
      output.replaceChildren(
        element(
          "p",
          "muted logs-empty",
          entries.length
            ? "No log entries match the current filters."
            : "No log entries yet.",
        ),
      );
    } else {
      output.replaceChildren(
        ...logsFiltered.map((entry) => {
          const row = element("div", `log-row log-row-${entry.severity}`);
          const summary = element("span", "log-summary");
          summary.append(
            ...logSegments(entry.summary).map((segment) =>
              element("span", segment.className, segment.text),
            ),
          );
          row.append(
            element(
              "span",
              `log-severity log-severity-${entry.severity}`,
              entry.severity.toUpperCase(),
            ),
            element("span", "log-source-name", entry.source),
            summary,
          );
          if (entry.count > 1) {
            const badge = element("span", "log-count", `x${entry.count}`);
            badge.title = `Repeated ${entry.count} times`;
            badge.setAttribute(
              "aria-label",
              `Repeated ${entry.count} times`,
            );
            row.append(badge);
          }
          if (entry.detail || entry.raw.trim().startsWith("{")) {
            const details = element("details", "log-raw");
            details.append(
              element("summary", "", "Raw"),
              element("pre", "", entry.raw),
            );
            row.append(details);
          }
          return row;
        }),
      );
    }
    if (atEnd) output.scrollTop = output.scrollHeight;
  }

  async function refreshLogs(scrollToEnd = false) {
    if (logsPaused) {
      renderLogs(scrollToEnd);
      return;
    }
    const text = (await deps.desktop.readLogs()) || "";
    const changed = text !== logsRawText;
    logsRawText = text;
    if (changed || scrollToEnd) renderLogs(scrollToEnd);
  }

  function saveFilteredLogs() {
    if (!logsFiltered.length) {
      deps.noticeGentle("No filtered log entries to save.");
      return;
    }
    const url = URL.createObjectURL(
      new Blob([formatLogEntries(logsFiltered)], { type: "text/plain" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "akho-logs-filtered.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  let runtimeProblems: ProblemDiagnostic[] = [];
  let selectedProblemDetail = "";

  function ingestProblem(problem: ProblemDiagnostic) {
    if (
      /ResizeObserver loop|unknown workspace/i.test(
        `${problem.message} ${problem.detail ?? ""}`,
      )
    ) {
      return;
    }
    const matched =
      problem.source === "Tool" || problem.source === "Console"
        ? matchProblemsInText(problem.detail || problem.message)
        : [];
    let next = runtimeProblems;
    for (const item of matched) next = addProblem(next, item);
    next = addProblem(next, problem);
    if (next !== runtimeProblems) {
      runtimeProblems = next;
      updateProblemsBadge();
      if (deps.isPanelOpen("problems")) renderProblems();
    }
  }

  function allProblems(): ProblemDiagnostic[] {
    const rank = (severity: ProblemDiagnostic["severity"]) =>
      severity === "error" ? 0 : severity === "warning" ? 1 : 2;
    return [...deps.collectMarkerProblems(), ...runtimeProblems].sort(
      (a, b) => rank(a.severity) - rank(b.severity) || (b.at ?? 0) - (a.at ?? 0),
    );
  }

  function updateProblemsBadge() {
    const badge = document.getElementById("problems-badge");
    if (!badge) return;
    const count = problemCounts(allProblems()).actionable;
    badge.textContent = count ? String(count) : "";
    badge.hidden = count === 0;
    const tab = document.querySelector('[data-panel="problems"]');
    tab?.setAttribute(
      "aria-label",
      count ? `Problems, ${count} problems` : "Problems, no problems",
    );
  }

  function renderProblems() {
    const list = byId("problems-list");
    const summary = byId("problems-summary");
    const detail = byId("problems-detail");
    const problems = allProblems();
    const { errors, warnings, info, actionable } = problemCounts(problems);
    summary.textContent =
      (actionable
        ? `${actionable} problems, ${errors} errors, ${warnings} warnings${info ? `, ${info} info` : ""}`
        : info
          ? `No problems detected, ${info} info`
          : "No problems detected") +
      ". Built-in diagnostics only, no language server is connected.";
    detail.textContent = selectedProblemDetail;
    detail.hidden = !selectedProblemDetail;
    if (!problems.length) {
      list.replaceChildren(
        element(
          "div",
          "problems-empty",
          "No problems from built-in Monaco diagnostics, tools, console, CSP, or runtime. No language server is connected.",
        ),
      );
      updateProblemsBadge();
      return;
    }
    const rows = problems.slice(0, 200).map((problem) => {
      const row = element("button", "problem-row");
      row.type = "button";
      row.dataset.source = problem.source;
      row.classList.add(`problem-${problem.severity}`);
      row.setAttribute(
        "aria-label",
        `${problem.severity} from ${problem.source}: ${problem.message}`,
      );
      row.append(
        element(
          "span",
          `problem-severity ${problem.severity}`,
          `${problem.severity === "error" ? "⛔" : problem.severity === "warning" ? "⚠" : "ℹ"} ${problem.severity}`,
        ),
        element("span", "problem-source", problem.source),
      );
      if (problem.file) {
        row.append(
          element("span", "problem-file", problem.file),
          ...(problem.line
            ? [
                element(
                  "span",
                  "problem-location",
                  `:${problem.line}${problem.column ? `:${problem.column}` : ""}`,
                ),
              ]
            : []),
        );
      }
      row.append(element("span", "problem-message", problem.message));
      row.title = problem.detail || problem.message;
      row.onclick = async () => {
        selectedProblemDetail = [
          `${problem.source} ${problem.severity}: ${problem.message}`,
          problem.file
            ? `File: ${problem.file}${problem.line ? ` line ${problem.line}` : ""}${problem.column ? ` column ${problem.column}` : ""}`
            : "",
          problem.at ? `Time: ${new Date(problem.at).toLocaleTimeString()}` : "",
          problem.detail && problem.detail !== problem.message
            ? problem.detail
            : "",
        ]
          .filter(Boolean)
          .join("\n");
        renderProblems();
        if (!problem.file) return;
        await deps.openProblemFile(problem.file, problem.line, problem.column);
      };
      return row;
    });
    list.replaceChildren(...rows);
    updateProblemsBadge();
  }

  function installProblemCapture() {
    window.addEventListener("error", (event) => {
      ingestProblem({
        source: "Runtime",
        severity: "error",
        message: event.message || "Runtime error",
        file: event.filename || undefined,
        line: event.lineno || undefined,
        column: event.colno || undefined,
        detail: event.error instanceof Error ? event.error.stack : undefined,
      });
    });
    window.addEventListener("unhandledrejection", (event) => {
      ingestProblem({
        source: "Runtime",
        severity: "error",
        message: `Unhandled rejection: ${String(event.reason).slice(0, 500)}`,
        detail:
          event.reason instanceof Error ? event.reason.stack : String(event.reason),
      });
    });
    document.addEventListener("securitypolicyviolation", (event) => {
      ingestProblem({
        source: "CSP",
        severity: "error",
        message: `CSP violation: ${event.violatedDirective} blocked ${event.blockedURI || "inline"}`,
        file: event.sourceFile || undefined,
        line: event.lineNumber || undefined,
        column: event.columnNumber || undefined,
        detail: event.originalPolicy,
      });
    });
    for (const level of ["error", "warn"] as const) {
      const original = console[level].bind(console);
      console[level] = (...args: unknown[]) => {
        ingestProblem({
          source: "Console",
          severity: level === "error" ? "error" : "warning",
          message: args.map(String).join(" ").slice(0, 500),
          detail: args.map(String).join("\n"),
        });
        original(...args);
      };
    }
    window.addEventListener("message", (event) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: string;
        diagnostic?: ProblemDiagnostic;
      };
      if (data?.type === "akho/diagnostic" && data.diagnostic?.message) {
        ingestProblem(data.diagnostic);
      }
    });
    let editorFieldCounter = 0;
    const tagEditorFields = () => {
      for (const field of document.querySelectorAll<HTMLTextAreaElement>(
        ".monaco-editor textarea",
      )) {
        if (!field.id) {
          editorFieldCounter += 1;
          field.id = `editor-input-${editorFieldCounter}`;
        }
        if (!field.name) field.name = field.id;
        if (!field.getAttribute("autocomplete")) {
          field.setAttribute("autocomplete", "off");
        }
        if (!field.getAttribute("aria-label")) {
          field.setAttribute("aria-label", "Editor input");
        }
      }
    };
    tagEditorFields();
    new MutationObserver(tagEditorFields).observe(document.body, {
      childList: true,
      subtree: true,
    });
    deps.onMarkersChanged(() => {
      updateProblemsBadge();
      if (deps.isPanelOpen("problems")) renderProblems();
    });
  }

  function wireDiagnosticsPanel() {
    byId("problems-clear").onclick = () => {
      runtimeProblems = [];
      selectedProblemDetail = "";
      renderProblems();
    };
    byId<HTMLInputElement>("logs-search").oninput = () => renderLogs();
    byId<HTMLSelectElement>("logs-severity").onchange = () => renderLogs();
    byId<HTMLSelectElement>("logs-source").onchange = () => renderLogs();
    byId<HTMLButtonElement>("logs-pause").onclick = (event) => {
      logsPaused = !logsPaused;
      const button = event.currentTarget as HTMLButtonElement;
      button.textContent = logsPaused ? "Resume" : "Pause";
      button.title = logsPaused ? "Resume log updates" : "Pause log updates";
      button.setAttribute("aria-pressed", String(logsPaused));
      if (logsPaused) renderLogs();
      else void refreshLogs(true);
    };
    byId("logs-clear").onclick = () => {
      logsClearedText = logsRawText;
      byId<HTMLButtonElement>("logs-restore").hidden = false;
      renderLogs();
    };
    byId("logs-restore").onclick = () => {
      logsClearedText = null;
      byId<HTMLButtonElement>("logs-restore").hidden = true;
      renderLogs(true);
    };
    byId("logs-copy").onclick = () => {
      if (!logsFiltered.length) {
        deps.noticeGentle("No filtered log entries to copy.");
        return;
      }
      void navigator.clipboard?.writeText(formatLogEntries(logsFiltered));
    };
    byId("logs-save").onclick = saveFilteredLogs;
    setInterval(() => {
      if (deps.isPanelOpen("logs") && !logsPaused) void refreshLogs();
    }, 3000);
    const refreshToolStatus = async () => {
      try {
        const status = await deps.desktop.toolsStatus();
        runtimeProblems = replaceProblemsBySource(
          runtimeProblems,
          ["CodeReview", "GitHubMCP"],
          toolStatusProblems(status),
        );
        updateProblemsBadge();
        if (deps.isPanelOpen("problems")) renderProblems();
      } catch {}
    };
    void refreshToolStatus();
    setInterval(() => void refreshToolStatus(), 4000);
  }

  return {
    showLogs,
    refreshLogs,
    renderProblems,
    ingestProblem,
    installProblemCapture,
    updateProblemsBadge,
    wireDiagnosticsPanel,
    clearRuntimeProblems: () => {
      runtimeProblems = [];
      selectedProblemDetail = "";
    },
  };
}
