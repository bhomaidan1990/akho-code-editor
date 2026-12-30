export interface ProblemDiagnostic {
  source: string;
  severity: "error" | "warning" | "info";
  message: string;
  file?: string;
  line?: number;
  column?: number;
  detail?: string;
  at?: number;
}

export function problemKey(problem: ProblemDiagnostic): string {
  return [
    problem.source,
    problem.severity,
    problem.file ?? "",
    problem.line ?? "",
    problem.column ?? "",
    problem.message,
  ].join("|");
}

export function addProblem(
  problems: ProblemDiagnostic[],
  problem: ProblemDiagnostic,
  now = Date.now(),
): ProblemDiagnostic[] {
  const next = { ...problem, at: problem.at ?? now };
  const existing = problems.findIndex(
    (item) => problemKey(item) === problemKey(next),
  );
  if (existing >= 0) {
    if (now - (problems[existing].at ?? 0) < 5000) return problems;
    const copy = [...problems];
    copy[existing] = next;
    return copy;
  }
  return [...problems, next].slice(-200);
}

export function matchProblemsInText(
  text: string,
  fallbackSource = "Lint",
): ProblemDiagnostic[] {
  const problems: ProblemDiagnostic[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const tsc =
      line.match(
        /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s+(.+)$/,
      ) ??
      line.match(
        /^(.+?):(\d+):(\d+)\s+-\s+(error|warning)\s+(TS\d+):\s+(.+)$/,
      );
    if (tsc) {
      problems.push({
        source: "Type",
        severity: tsc[4] === "warning" ? "warning" : "error",
        message: `${tsc[5]}: ${tsc[6]}`,
        file: tsc[1],
        line: Number(tsc[2]),
        column: Number(tsc[3]),
        detail: line,
      });
      continue;
    }
    const unix = line.match(
      /^(.+?):(\d+):(\d+):\s+(error|warning|info)?\s*(.+)$/,
    );
    if (unix && /\.[a-z0-9]+$/i.test(unix[1])) {
      problems.push({
        source: fallbackSource,
        severity:
          unix[4] === "warning"
            ? "warning"
            : unix[4] === "info"
              ? "info"
              : "error",
        message: unix[5],
        file: unix[1],
        line: Number(unix[2]),
        column: Number(unix[3]),
        detail: line,
      });
    }
  }
  return problems;
}

export interface ToolStatus {
  codeReview?: { state: string; detail: string; workspace?: string };
  github?: { state: string; detail: string; repo?: { owner: string; repo: string } | null };
}

export function toolStatusProblems(status: ToolStatus): ProblemDiagnostic[] {
  const problems: ProblemDiagnostic[] = [];
  if (status.codeReview) {
    problems.push({
      source: "CodeReview",
      severity:
        status.codeReview.state === "error"
          ? "error"
          : status.codeReview.state === "indexing"
            ? "warning"
            : "info",
      message: status.codeReview.detail,
      detail: status.codeReview.detail,
    });
  }
  if (status.github) {
    problems.push({
      source: "GitHubMCP",
      severity: status.github.state === "error" ? "error" : "info",
      message: status.github.detail,
      detail: status.github.detail,
    });
  }
  return problems;
}

export function replaceProblemsBySource(
  problems: ProblemDiagnostic[],
  sources: string[],
  next: ProblemDiagnostic[],
): ProblemDiagnostic[] {
  return [...problems.filter((p) => !sources.includes(p.source)), ...next];
}

export function problemCounts(problems: ProblemDiagnostic[]) {
  const errors = problems.filter((item) => item.severity === "error").length;
  const warnings = problems.filter(
    (item) => item.severity === "warning",
  ).length;
  const info = problems.length - errors - warnings;
  return { errors, warnings, info, actionable: errors + warnings };
}
