import type { GitFileChange, GitRequest, GitResult, GitState } from "../../integration/hostApi.ts";
import { isManagedPlanPath } from "../planning/planPreview.ts";

interface GitGroups {
  staged: GitFileChange[];
  changes: GitFileChange[];
  untracked: GitFileChange[];
  conflicts: GitFileChange[];
}

export function groupGitChanges(files: GitFileChange[]): GitGroups {
  const groups: GitGroups = {
    staged: [],
    changes: [],
    untracked: [],
    conflicts: [],
  };
  for (const file of files) {
    if (file.index === "?" && file.worktree === "?") {
      groups.untracked.push(file);
    } else if (
      file.index === "U" ||
      file.worktree === "U" ||
      (file.index === "A" && file.worktree === "A") ||
      (file.index === "D" && file.worktree === "D")
    ) {
      groups.conflicts.push(file);
    } else {
      if (file.index !== " " && file.index !== "?") groups.staged.push(file);
      if (file.worktree !== " " && file.worktree !== "?") {
        groups.changes.push(file);
      }
    }
  }
  return groups;
}

function isManagedPlanChange(file: GitFileChange): boolean {
  return isManagedPlanPath(file.path);
}

export function visibleGitFiles(
  files: GitFileChange[],
  showManagedPlans: boolean,
): GitFileChange[] {
  return showManagedPlans
    ? files
    : files.filter((file) => !isManagedPlanChange(file));
}

export function gitBadgeCount(
  state?: GitState,
  showManagedPlans = false,
): number {
  return state?.isRepo
    ? visibleGitFiles(state.files, showManagedPlans).length
    : 0;
}

interface GitGraphRow {
  hash: string;
  lane: number;
  lanes: number;
  parentLanes: number[];
}

export function gitGraphRows(history: GitState["history"]): GitGraphRow[] {
  const lanes: (string | undefined)[] = [];
  return history.map((commit) => {
    let lane = lanes.indexOf(commit.hash);
    if (lane < 0) {
      lane = lanes.indexOf(undefined);
      if (lane < 0) lane = lanes.push(undefined) - 1;
    }
    lanes[lane] = commit.parents[0];
    const parentLanes = commit.parents.map((parent, index) => {
      if (index === 0) return lane;
      let parentLane = lanes.indexOf(parent);
      if (parentLane < 0) {
        parentLane = lanes.indexOf(undefined);
        if (parentLane < 0) parentLane = lanes.push(parent) - 1;
        else lanes[parentLane] = parent;
      }
      return parentLane;
    });
    return {
      hash: commit.hash,
      lane,
      lanes: Math.max(1, lanes.length),
      parentLanes,
    };
  });
}

// Keep visible diff if post-action refresh fails transiently.
export function refreshedGitDiff(
  current: GitResult["diff"],
  refreshed: GitResult,
): GitResult["diff"] {
  return refreshed.ok ? refreshed.diff : current;
}

interface GitPanelHandlers {
  action(request: GitRequest): Promise<void>;
  openDiff(file: GitFileChange, staged: boolean): Promise<void>;
  closeDiff(): void;
  refresh(): Promise<void>;
  showManagedPlans?: boolean;
  onToggleManagedPlans?: (show: boolean) => void;
  deleteManagedPlan?: (path: string) => void | Promise<void>;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(
  label: string,
  title: string,
  onClick: () => void,
  disabled = false,
): HTMLButtonElement {
  const node = el("button", "button secondary small git-btn", label);
  node.type = "button";
  node.title = title;
  node.setAttribute("aria-label", title);
  node.disabled = disabled;
  node.onclick = onClick;
  return node;
}

const ICON_PATHS: Record<string, string> = {
  refresh: "M13 2.5v3h-3M13 5.5a5 5 0 1 0 1 4",
  fetch: "M8 2v7M5.5 6.5 8 9l2.5-2.5M3 13.5h10",
  pull: "M8 2v8M5 7l3 3 3-3M3 13.5h10",
  push: "M8 10V2M5 5l3-3 3 3M3 13.5h10",
  branch: "M5 3v10M5 5c4 0 6-1 6-3M11 8v5",
  plus: "M8 3v10M3 8h10",
  minus: "M3 8h10",
  trash: "M3 4h10M6 4V2.5h4V4M4.5 4l.7 9h5.6l.7-9",
  discard: "M6 3 3.5 5.5 6 8M3.5 5.5H10a3.5 3.5 0 0 1 0 7H6",
  check: "m3 8.5 3.5 3.5L13 4.5",
  chevron: "m4 6 4 4 4-4",
  diff: "M5 2v12M11 2v12M5 6h6M5 10h6",
  close: "m4 4 8 8M12 4l-8 8",
};

function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "git-icon");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", ICON_PATHS[name] ?? "");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.3");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  if (name === "branch") {
    for (const [cx, cy] of [[5, 3], [5, 13], [11, 8]] as const) {
      const circle = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "circle",
      );
      circle.setAttribute("cx", String(cx));
      circle.setAttribute("cy", String(cy));
      circle.setAttribute("r", "1.6");
      circle.setAttribute("fill", "none");
      circle.setAttribute("stroke", "currentColor");
      circle.setAttribute("stroke-width", "1.3");
      svg.append(circle);
    }
  }
  return svg;
}

function iconButton(
  name: string,
  title: string,
  onClick: () => void,
  disabled = false,
): HTMLButtonElement {
  const node = el("button", "git-icon-btn");
  node.type = "button";
  node.title = title;
  node.setAttribute("aria-label", title);
  node.disabled = disabled;
  node.onclick = onClick;
  node.append(icon(name));
  return node;
}

export function renderGitPanel(
  container: HTMLElement,
  state: GitState | undefined,
  diff: GitResult["diff"],
  commitText: string | undefined,
  busy: boolean,
  message: string,
  handlers: GitPanelHandlers,
): void {
  container.replaceChildren();
  const head = el("div", "git-head");
  head.append(el("span", "git-title", "Source Control"));
  const headActions = el("span", "git-head-actions");
  headActions.append(
    iconButton("refresh", "Refresh", () => void handlers.refresh(), busy),
  );
  head.append(headActions);
  container.append(head);
  if (message) container.append(el("div", "git-message", message));
  if (!state) {
    container.append(
      el("p", "muted", busy ? "Loading git status..." : "No git state yet."),
    );
    return;
  }
  if (!state.isRepo) {
    container.append(
      el(
        "p",
        "muted",
        state.gitMissing
          ? "git binary not found on this machine."
          : "This workspace is not a git repository.",
      ),
    );
    return;
  }

  const branchRow = el("div", "git-row");
  const branchSelect = el("select", "git-branch-select");
  branchSelect.id = "git-branch-select";
  branchSelect.name = "git-branch-select";
  branchSelect.autocomplete = "off";
  branchSelect.title = "Switch branch";
  branchSelect.setAttribute("aria-label", "Switch branch");
  branchSelect.disabled = busy;
  const current = state.detached
    ? `HEAD (${state.head ?? "detached"})`
    : state.branch;
  for (const name of state.branches) {
    const option = el("option", undefined, name);
    option.value = name;
    option.selected = name === state.branch && !state.detached;
    branchSelect.append(option);
  }
  if (state.detached) {
    const option = el("option", undefined, current);
    option.value = "";
    option.selected = true;
    branchSelect.prepend(option);
  }
  branchSelect.onchange = () => {
    if (branchSelect.value && branchSelect.value !== state.branch) {
      void handlers.action({
        action: "switchBranch",
        name: branchSelect.value,
      });
    }
  };
  branchRow.append(icon("branch"), branchSelect);
  branchRow.append(
    iconButton(
      "plus",
      "New branch",
      () => {
        const name = window.prompt("New branch name");
        if (name) {
          void handlers.action({ action: "switchBranch", name, create: true });
        }
      },
      busy,
    ),
  );
  container.append(branchRow);
  container.append(
    el(
      "div",
      "git-meta muted",
      `${current}${state.upstream ? ` -> ${state.upstream}` : " (no upstream)"}  ↑${state.ahead} ↓${state.behind}${state.truncated ? "  (file list truncated)" : ""}`,
    ),
  );

  headActions.append(
    iconButton("fetch", "Fetch", () => void handlers.action({ action: "fetch" }), busy),
    iconButton("pull", "Pull", () => void handlers.action({ action: "pull" }), busy),
    iconButton(
      "push",
      "Push",
      () => {
        const protectedBranch = !!state.protectedBranch;
        if (
          protectedBranch &&
          !window.confirm(`Push to protected branch ${state.branch}?`)
        ) {
          return;
        }
        void handlers.action({
          action: "push",
          confirmProtected: protectedBranch,
        });
      },
      busy,
    ),
  );

  const showManagedPlans = handlers.showManagedPlans ?? false;
  const visibleFiles = visibleGitFiles(state.files, showManagedPlans);
  const managedFiles = state.files.filter(isManagedPlanChange);
  const hiddenManaged = showManagedPlans ? [] : managedFiles;
  const hiddenStagedManaged = hiddenManaged.some(
    (file) => file.index !== " " && file.index !== "?",
  );
  const groups = groupGitChanges(visibleFiles);
  const commitBox = el("input", "git-commit-box");
  commitBox.id = "git-commit-message";
  commitBox.name = "git-commit-message";
  commitBox.autocomplete = "off";
  commitBox.placeholder = `Message (Ctrl+Enter to commit on ${current})`;
  commitBox.setAttribute("aria-label", "Commit message");
  commitBox.disabled = busy;
  const doCommit = () =>
    void handlers.action({ action: "commit", message: commitBox.value });
  commitBox.onkeydown = (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (groups.staged.length && !hiddenStagedManaged) doCommit();
    }
  };
  const split = el("div", "git-commit-split");
  const commitMain = el("button", "git-commit-main");
  commitMain.type = "button";
  commitMain.title = hiddenStagedManaged
    ? "Show managed plans before committing, a managed plan is staged"
    : "Commit staged";
  commitMain.setAttribute("aria-label", commitMain.title);
  commitMain.disabled =
    busy || groups.staged.length === 0 || hiddenStagedManaged;
  commitMain.onclick = doCommit;
  commitMain.append(icon("check"), el("span", undefined, "Commit"));
  const menu = el("div", "git-commit-menu");
  menu.hidden = true;
  const menuCommit = button("Commit staged", "Commit staged", doCommit, busy || groups.staged.length === 0 || hiddenStagedManaged);
  const menuStash = button(
    "Stash changes",
    "Stash including untracked",
    () => void handlers.action({ action: "stashPush" }),
    busy || !visibleFiles.length,
  );
  menu.append(menuCommit, menuStash);
  const chevron = iconButton("chevron", "More commit actions", () => {
    menu.hidden = !menu.hidden;
  }, busy);
  chevron.className = "git-commit-chevron";
  split.append(commitMain, chevron, menu);
  container.append(commitBox, split);
  if (state.history[0]) {
    container.append(
      el(
        "div",
        "git-meta muted",
        `Last: ${state.history[0].shortHash} ${state.history[0].subject}`,
      ),
    );
  }

  if (visibleFiles.length) {
    const changesHead = el("div", "git-changes-head");
    changesHead.append(
      el("span", "git-group-name", "Changes"),
      el("span", "git-count-pill", String(visibleFiles.length)),
    );
    const changesActions = el("span", "git-head-actions");
    changesActions.append(
      iconButton(
        "discard",
        "Discard all changes",
        () => {
          if (!window.confirm("Discard all changes?")) return;
          void (async () => {
            for (const file of [...groups.changes, ...groups.conflicts].filter(
              (item) => !isManagedPlanChange(item),
            ))
              await handlers.action({ action: "discard", path: file.path, confirm: true });
            for (const file of groups.untracked.filter(
              (item) => !isManagedPlanChange(item),
            ))
              await handlers.action({ action: "deleteUntracked", path: file.path, confirm: true });
          })();
        },
        busy,
      ),
      iconButton(
        "plus",
        "Stage all changes",
        () => {
          void (async () => {
            for (const file of [...groups.changes, ...groups.untracked, ...groups.conflicts].filter(
              (item) => !isManagedPlanChange(item),
            ))
              await handlers.action({ action: "stage", path: file.path });
          })();
        },
        busy,
      ),
      iconButton("refresh", "Refresh", () => void handlers.refresh(), busy),
    );
    changesHead.append(changesActions);
    container.append(changesHead);
  }
  if (managedFiles.length) {
    const notice = el("div", "git-managed-plans");
    const count = managedFiles.length;
    const label = `${count} managed plan file${count === 1 ? "" : "s"} ${showManagedPlans ? "shown" : "hidden"}`;
    notice.append(
      el(
        "span",
        "muted",
        hiddenStagedManaged
          ? `${label}, including staged. Show them before committing.`
          : label,
      ),
    );
    const toggle = button(
      showManagedPlans ? "Hide managed plans" : "Show managed plans",
      showManagedPlans ? "Hide managed plans" : "Show managed plans",
      () => handlers.onToggleManagedPlans?.(!showManagedPlans),
      busy,
    );
    toggle.setAttribute("aria-pressed", String(showManagedPlans));
    notice.append(toggle);
    container.append(notice);
  }
  const renderGroup = (
    title: string,
    files: GitFileChange[],
    staged: boolean,
  ) => {
    if (!files.length) return;
    const groupHead = el("div", "git-group-head");
    groupHead.append(
      el("h3", "git-group-title", title),
      el("span", "git-count-pill", String(files.length)),
    );
    container.append(groupHead);
    for (const file of files) {
      const row = el("div", "git-file-row");
      row.title = file.path;
      const letter = title === "Untracked" ? "U" : staged ? file.index : file.worktree;
      const slash = file.path.lastIndexOf("/");
      const baseName = slash >= 0 ? file.path.slice(slash + 1) : file.path;
      const dirName = slash >= 0 ? file.path.slice(0, slash) : "";
      const name = button(baseName, "Open diff", () => void handlers.openDiff(file, staged), busy);
      name.className = "git-file-name";
      row.append(name);
      if (dirName) row.append(el("span", "git-file-dir", dirName));
      if (file.additions !== undefined || file.deletions !== undefined) {
        row.append(
          el("span", "git-counts muted", `+${file.additions ?? 0} -${file.deletions ?? 0}`),
        );
      }
      const actions = el("span", "git-file-actions");
      actions.append(
        iconButton("diff", "Open diff", () => void handlers.openDiff(file, staged), busy),
      );
      if (isManagedPlanChange(file) && handlers.deleteManagedPlan) {
        actions.append(
          iconButton(
            "trash",
            "Delete managed plan",
            () => void handlers.deleteManagedPlan?.(file.path),
            busy,
          ),
        );
      } else if (title === "Untracked") {
        actions.append(
          iconButton("plus", "Stage file", () => void handlers.action({ action: "stage", path: file.path }), busy),
          iconButton("trash", "Delete untracked file", () => {
            if (window.confirm(`Delete untracked file ${file.path}?`)) {
              void handlers.action({ action: "deleteUntracked", path: file.path, confirm: true });
            }
          }, busy),
        );
      } else if (staged) {
        actions.append(
          iconButton("minus", "Unstage file", () => void handlers.action({ action: "unstage", path: file.path }), busy),
        );
      } else {
        actions.append(
          iconButton("discard", "Discard changes", () => {
            if (window.confirm(`Discard changes in ${file.path}?`)) {
              void handlers.action({ action: "discard", path: file.path, confirm: true });
            }
          }, busy),
          iconButton("plus", "Stage file", () => void handlers.action({ action: "stage", path: file.path }), busy),
        );
      }
      row.append(actions, el("span", `git-status-letter status-${letter}`, letter));
      container.append(row);
    }
  };
  renderGroup("Merge Changes", groups.conflicts, false);
  renderGroup("Staged Changes", groups.staged, true);
  renderGroup("Changes", groups.changes, false);
  renderGroup("Untracked", groups.untracked, false);
  if (!visibleFiles.length) {
    container.append(el("p", "muted", "Working tree clean."));
  }

  if (diff) {
    container.append(
      el(
        "h3",
        "git-group-title",
        `Diff: ${diff.path}${diff.staged ? " (staged)" : ""}`,
      ),
    );
    if (diff.binary)
      container.append(el("p", "muted", "Binary file, no text diff."));
    diff.hunks.forEach((hunk, index) => {
      const row = el("div", "git-file-row");
      row.append(
        el(
          "span",
          "git-hunk-label",
          `Hunk ${index + 1} +${hunk.additions} -${hunk.deletions}`,
        ),
      );
      if (diff.staged) {
        row.append(
          iconButton(
            "minus",
            "Unstage hunk",
            () =>
              void handlers.action({
                action: "unstageHunk",
                path: hunk.path,
                patch: hunk.patch,
              }),
            busy,
          ),
        );
      } else {
        row.append(
          iconButton(
            "plus",
            "Stage hunk",
            () =>
              void handlers.action({
                action: "stageHunk",
                path: hunk.path,
                patch: hunk.patch,
              }),
            busy,
          ),
          iconButton(
            "discard",
            "Discard hunk",
            () => {
              if (window.confirm("Discard this hunk?")) {
                void handlers.action({
                  action: "discardHunk",
                  path: hunk.path,
                  patch: hunk.patch,
                  confirm: true,
                });
              }
            },
            busy,
          ),
        );
      }
      container.append(row);
    });
    container.append(
      iconButton("close", "Close diff", () => handlers.closeDiff(), busy),
    );
  }

  const graphBox = el("div", "git-graph-section");
  const graphHead = el("div", "git-group-head");
  graphHead.append(el("h3", "git-group-title", "Graph"));
  graphBox.append(graphHead);
  const graphRows = gitGraphRows(state.history);
  const laneColors = ["#2fbf8f", "#5c9ce6", "#e8b34b", "#e05d5d", "#b48ce8"];
  state.history.forEach((commit, index) => {
    const graph = graphRows[index];
    const row = button(
      "",
      `${commit.author} ${commit.date}`,
      () => void handlers.action({ action: "commitDiff", hash: commit.hash }),
      busy,
    );
    row.className = "git-graph-row";
    const width = Math.max(18, graph.lanes * 14);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${width} 40`);
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", "40");
    svg.setAttribute("aria-hidden", "true");
    const x = (lane: number) => 7 + lane * 14;
    for (const parentLane of graph.parentLanes) {
      const line = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "path",
      );
      line.setAttribute(
        "d",
        parentLane === graph.lane
          ? `M ${x(graph.lane)} 20 L ${x(parentLane)} 40`
          : `M ${x(graph.lane)} 20 C ${x(graph.lane)} 32, ${x(parentLane)} 28, ${x(parentLane)} 40`,
      );
      line.setAttribute("stroke", laneColors[parentLane % laneColors.length]);
      line.setAttribute("fill", "none");
      line.setAttribute("stroke-width", "2");
      svg.append(line);
    }
    if (index > 0) {
      const line = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "line",
      );
      line.setAttribute("x1", String(x(graph.lane)));
      line.setAttribute("y1", "0");
      line.setAttribute("x2", String(x(graph.lane)));
      line.setAttribute("y2", "20");
      line.setAttribute("stroke", laneColors[graph.lane % laneColors.length]);
      line.setAttribute("stroke-width", "2");
      svg.prepend(line);
    }
    const node = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "circle",
    );
    node.setAttribute("cx", String(x(graph.lane)));
    node.setAttribute("cy", "20");
    node.setAttribute("r", commit.parents.length > 1 ? "5" : "4");
    node.setAttribute("fill", laneColors[graph.lane % laneColors.length]);
    node.setAttribute("stroke", "var(--bg)");
    node.setAttribute("stroke-width", "2");
    svg.append(node);
    const text = el("span", "git-graph-text");
    const subject = el("span", "git-graph-subject", commit.subject);
    const meta = el(
      "span",
      "git-graph-meta muted",
      `${commit.shortHash} ${commit.author} ${commit.date}`,
    );
    const second = el("span", "git-graph-second");
    second.append(meta);
    for (const ref of commit.refs) {
      const chip = el("span", "git-ref-chip", ref.replace("HEAD -> ", ""));
      chip.title = chip.textContent ?? "";
      second.append(chip);
    }
    text.append(subject, second);
    row.append(svg, text);
    graphBox.append(row);
  });
  if (commitText) {
    const pre = el("pre", "git-commit-diff", commitText);
    graphBox.append(pre);
  }

  container.append(el("h3", "git-group-title", "Stash"));
  const stashBox = el("input", "git-stash-box");
  stashBox.id = "git-stash-message";
  stashBox.name = "git-stash-message";
  stashBox.autocomplete = "off";
  stashBox.placeholder = "Stash message";
  stashBox.setAttribute("aria-label", "Stash message");
  stashBox.disabled = busy;
  container.append(
    stashBox,
    button(
      "Stash changes",
      "Stash including untracked",
      () =>
        void handlers.action({
          action: "stashPush",
          message: stashBox.value || undefined,
        }),
      busy || !visibleFiles.length,
    ),
  );
  for (const stash of state.stashes) {
    const row = el("div", "git-file-row");
    row.append(
      el("span", "git-hunk-label", `stash@{${stash.index}} ${stash.message}`),
    );
    row.append(
      button(
        "Apply",
        "Apply stash",
        () =>
          void handlers.action({ action: "stashApply", index: stash.index }),
        busy,
      ),
      button(
        "Pop",
        "Pop stash",
        () => {
          if (window.confirm(`Pop stash@{${stash.index}}?`)) {
            void handlers.action({
              action: "stashPop",
              index: stash.index,
              confirm: true,
            });
          }
        },
        busy,
      ),
      button(
        "Drop",
        "Drop stash",
        () => {
          if (window.confirm(`Drop stash@{${stash.index}} permanently?`)) {
            void handlers.action({
              action: "stashDrop",
              index: stash.index,
              confirm: true,
            });
          }
        },
        busy,
      ),
    );
    container.append(row);
  }
  container.append(graphBox);
}
