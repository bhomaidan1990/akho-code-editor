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


export interface PanelTextSegment {
  text: string;
  className: string;
  style?: string;
}

const ansiNames = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];

function ansi256(code: number): string {
  if (code < 16) {
    const base = ["#000000", "#cd3131", "#0dbc79", "#e5e510", "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5", "#666666", "#f14c4c", "#23d18b", "#f5f543", "#3b8eea", "#d670d6", "#29b8db", "#ffffff"];
    return base[code];
  }
  if (code >= 232) {
    const v = 8 + (code - 232) * 10;
    return `rgb(${v} ${v} ${v})`;
  }
  const n = code - 16;
  const channel = (v: number) => (v ? v * 40 + 55 : 0);
  return `rgb(${channel(Math.floor(n / 36))} ${channel(Math.floor(n / 6) % 6)} ${channel(n % 6)})`;
}

export function ansiSegments(input: string): PanelTextSegment[] {
  const text = input
    .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  const segments: PanelTextSegment[] = [];
  let classes = new Set<string>();
  let style = "";
  let last = 0;
  const push = (value: string) => {
    if (value) segments.push({ text: value, className: [...classes].join(" "), style: style || undefined });
  };
  for (const match of text.matchAll(/\x1b\[([0-9;?]*)([ -/]*)([@-~])/g)) {
    push(text.slice(last, match.index));
    last = match.index + match[0].length;
    if (match[3] !== "m") continue;
    const codes = (match[1] || "0").split(";").map((v) => Number(v || 0));
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (code === 0) { classes = new Set(); style = ""; }
      else if (code === 1) classes.add("ansi-bold");
      else if (code === 2) classes.add("ansi-dim");
      else if (code === 3) classes.add("ansi-italic");
      else if (code === 4) classes.add("ansi-underline");
      else if (code === 22) { classes.delete("ansi-bold"); classes.delete("ansi-dim"); }
      else if (code === 23) classes.delete("ansi-italic");
      else if (code === 24) classes.delete("ansi-underline");
      else if (code >= 30 && code <= 37) { classes = new Set([...classes].filter((c) => !c.startsWith("ansi-fg-"))); classes.add(`ansi-fg-${ansiNames[code - 30]}`); }
      else if (code >= 90 && code <= 97) { classes = new Set([...classes].filter((c) => !c.startsWith("ansi-fg-"))); classes.add(`ansi-fg-bright-${ansiNames[code - 90]}`); }
      else if (code >= 40 && code <= 47) { classes = new Set([...classes].filter((c) => !c.startsWith("ansi-bg-"))); classes.add(`ansi-bg-${ansiNames[code - 40]}`); }
      else if (code >= 100 && code <= 107) { classes = new Set([...classes].filter((c) => !c.startsWith("ansi-bg-"))); classes.add(`ansi-bg-bright-${ansiNames[code - 100]}`); }
      else if (code === 39) classes = new Set([...classes].filter((c) => !c.startsWith("ansi-fg-")));
      else if (code === 49) classes = new Set([...classes].filter((c) => !c.startsWith("ansi-bg-")));
      else if ((code === 38 || code === 48) && codes[i + 1] === 5 && codes[i + 2] !== undefined) {
        style = `${code === 38 ? "color" : "background-color"}:${ansi256(codes[i + 2])}`;
        i += 2;
      } else if ((code === 38 || code === 48) && codes[i + 1] === 2 && codes[i + 4] !== undefined) {
        style = `${code === 38 ? "color" : "background-color"}:rgb(${codes[i + 2]} ${codes[i + 3]} ${codes[i + 4]})`;
        i += 4;
      }
    }
  }
  push(text.slice(last).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, ""));
  return segments;
}

export function logSegments(line: string): PanelTextSegment[] {
  const pattern = /(\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b|\b\d{2}:\d{2}:\d{2}\b|\b(?:ERROR|ERR|FATAL|WARN(?:ING)?|INFO|DEBUG|TRACE)\b|\[[A-Za-z][\w .-]{1,40}\]|\/(?:[\w.@-]+)(?:\/[\w.@-]+)+(?::\d+(?::\d+)?)?|\b[\w./-]+\.[A-Za-z]{1,8}:\d+(?::\d+)?\b)/g;
  const segments: PanelTextSegment[] = [];
  let last = 0;
  for (const match of line.matchAll(pattern)) {
    if (match.index > last) segments.push({ text: line.slice(last, match.index), className: "" });
    const value = match[0];
    const upper = value.toUpperCase();
    const className = /^(ERROR|ERR|FATAL)$/.test(upper) ? "log-error"
      : /^WARN/.test(upper) ? "log-warning"
      : upper === "INFO" ? "log-info"
      : /^(DEBUG|TRACE)$/.test(upper) ? "log-debug"
      : value.startsWith("[") ? "log-source"
      : value.includes("/") ? "log-path"
      : "log-time";
    segments.push({ text: value, className });
    last = match.index + value.length;
  }
  if (last < line.length) segments.push({ text: line.slice(last), className: "" });
  return segments.length ? segments : [{ text: line, className: "" }];
}

export type LogSeverity = "error" | "warning" | "info" | "debug" | "other";

export interface LogEntry {
  severity: LogSeverity;
  source: string;
  summary: string;
  raw: string;
  count: number;
  detail?: string;
}

export interface LogFilter {
  query?: string;
  severity?: LogSeverity | "all";
  source?: string;
}

function logSeverity(value: unknown): LogSeverity | undefined {
  if (typeof value === "number") {
    if (value >= 50) return "error";
    if (value >= 40) return "warning";
    if (value >= 30) return "info";
    if (value > 0) return "debug";
    return undefined;
  }
  const text = String(value ?? "").toLowerCase();
  if (/^(error|err|fatal|critical|panic)$/.test(text)) return "error";
  if (/^(warn|warning)$/.test(text)) return "warning";
  if (/^(info|notice|log)$/.test(text)) return "info";
  if (/^(debug|trace|verbose)$/.test(text)) return "debug";
  return undefined;
}

function textField(record: Record<string, unknown>, names: string[]): string {
  for (const name of names) {
    const value = record[name];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return "";
}

function jsonLogEntry(line: string): LogEntry | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return undefined;
  try {
    const record = JSON.parse(trimmed) as Record<string, unknown>;
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      return undefined;
    }
    const event = textField(record, ["event", "type", "code", "name"]);
    const message = textField(record, ["message", "msg", "error", "reason", "detail"]);
    const summary =
      event && message && message !== event
        ? `${event}: ${message}`
        : event || message || trimmed.slice(0, 160);
    const source =
      textField(record, ["source", "logger", "module", "component", "service"]) ||
      (event.includes(".") ? event.split(".")[0] : "") ||
      "app";
    const severity =
      logSeverity(record.level ?? record.severity ?? record.lvl) ??
      (record.error ? "error" : /invalid|failed|error/i.test(event) ? "warning" : "info");
    return {
      severity,
      source,
      summary,
      raw: line,
      count: 1,
    };
  } catch {
    return undefined;
  }
}

function plainLogEntry(line: string): LogEntry {
  const severityMatch = line.match(/\b(ERROR|ERR|FATAL|WARN(?:ING)?|INFO|DEBUG|TRACE)\b/i);
  const sourceMatch = line.match(/\[([A-Za-z][\w .-]{0,40})\]/);
  let summary = line
    .replace(/^\s*\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\s*/, "")
    .trim();
  for (let i = 0; i < 2; i++) {
    summary = summary
      .replace(/^(?:ERROR|ERR|FATAL|WARN(?:ING)?|INFO|DEBUG|TRACE)\b[:\s]*/i, "")
      .replace(/^\[[A-Za-z][\w .-]{0,40}\]\s*/, "")
      .trim();
  }
  return {
    severity: severityMatch ? (logSeverity(severityMatch[1]) ?? "other") : "other",
    source: sourceMatch?.[1]?.trim() || "app",
    summary: summary || line.trim(),
    raw: line,
    count: 1,
  };
}

export function parseLogEntries(text: string): LogEntry[] {
  const entries: LogEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const continuation =
      entries.length > 0 &&
      (/^\s+\S/.test(line) || /^\s*at\s+\S/.test(line)) &&
      !jsonLogEntry(line);
    if (continuation) {
      const previous = entries[entries.length - 1];
      previous.detail = previous.detail ? `${previous.detail}\n${line}` : line;
      previous.raw = `${previous.raw}\n${line}`;
      continue;
    }
    const entry = jsonLogEntry(line) ?? plainLogEntry(line);
    const previous = entries[entries.length - 1];
    if (
      previous &&
      previous.severity === entry.severity &&
      previous.source === entry.source &&
      previous.summary === entry.summary
    ) {
      previous.count += 1;
    } else {
      entries.push(entry);
    }
  }
  return entries;
}

export function logSources(entries: LogEntry[]): string[] {
  return [...new Set(entries.map((entry) => entry.source))];
}

export function filterLogEntries(
  entries: LogEntry[],
  filter: LogFilter,
): LogEntry[] {
  const query = filter.query?.trim().toLowerCase() ?? "";
  return entries.filter((entry) => {
    if (filter.severity && filter.severity !== "all" && entry.severity !== filter.severity) {
      return false;
    }
    if (filter.source && filter.source !== "all" && entry.source !== filter.source) {
      return false;
    }
    if (
      query &&
      !`${entry.severity} ${entry.source} ${entry.summary} ${entry.raw} ${entry.detail ?? ""}`
        .toLowerCase()
        .includes(query)
    ) {
      return false;
    }
    return true;
  });
}

export function formatLogEntries(entries: LogEntry[]): string {
  return entries
    .map((entry) =>
      entry.count > 1
        ? `${entry.raw}\n(repeated ${entry.count} times)`
        : entry.raw,
    )
    .join("\n");
}
