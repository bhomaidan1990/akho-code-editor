import assert from "node:assert/strict";
import { test } from "node:test";
import {
  gitBadgeCount,
  gitGraphRows,
  groupGitChanges,
  refreshedGitDiff,
  renderGitPanel,
  visibleGitFiles,
} from "./gitPanel.ts";

test("groups staged changes untracked conflicts", () => {
  const groups = groupGitChanges([
    { path: "a", index: "M", worktree: "M" },
    { path: "b", index: "?", worktree: "?" },
    { path: "c", index: "U", worktree: "U" },
    { path: "d", index: " ", worktree: "D" },
  ]);
  assert.deepEqual(
    groups.staged.map((f) => f.path),
    ["a"],
  );
  assert.deepEqual(
    groups.changes.map((f) => f.path),
    ["a", "d"],
  );
  assert.deepEqual(
    groups.untracked.map((f) => f.path),
    ["b"],
  );
  assert.deepEqual(
    groups.conflicts.map((f) => f.path),
    ["c"],
  );
  assert.equal(gitBadgeCount(undefined), 0);
});

test("failed refresh retains the currently displayed git diff", () => {
  const current = {
    path: "src/app.ts",
    staged: false,
    original: "before",
    modified: "after",
    hunks: [],
    binary: false,
  };
  assert.equal(
    refreshedGitDiff(current, {
      ok: false,
      message: "temporary git read failure",
    } as any),
    current,
  );
  const fresh = { ...current, modified: "latest" };
  assert.equal(
    refreshedGitDiff(current, { ok: true, diff: fresh } as any),
    fresh,
  );
});

test("successful refresh with no diff closes the previous diff", () => {
  const current = {
    path: "src/app.ts",
    staged: false,
    original: "before",
    modified: "after",
    hunks: [],
    binary: false,
  };
  assert.equal(refreshedGitDiff(current, { ok: true } as any), undefined);
});

class FakeEl {
  children: FakeEl[] = [];
  className = "";
  textContent = "";
  title = "";
  type = "";
  value = "";
  placeholder = "";
  rows = 0;
  disabled = false;
  selected = false;
  onclick: (() => void) | null = null;
  onkeydown: ((event: any) => void) | null = null;
  hidden = false;
  onchange: (() => void) | null = null;
  tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  append(...nodes: FakeEl[]) {
    this.children.push(...nodes);
  }
  prepend(node: FakeEl) {
    this.children.unshift(node);
  }
  setAttribute(_name: string, _value: string) {}
  replaceChildren() {
    this.children = [];
  }
}

function texts(el: FakeEl): string[] {
  return [el.textContent, ...el.children.flatMap(texts)].filter(Boolean);
}
function findAll(el: FakeEl, tag: string): FakeEl[] {
  return [
    ...(el.tag === tag ? [el] : []),
    ...el.children.flatMap((child) => findAll(child, tag)),
  ];
}
function gitState(overrides: Record<string, unknown> = {}): any {
  return {
    isRepo: true,
    branch: "work",
    detached: false,
    upstream: "origin/work",
    ahead: 2,
    behind: 1,
    files: [],
    truncated: false,
    branches: ["work", "main"],
    history: [
      {
        hash: "abc1234",
        shortHash: "abc123",
        subject: "Fix context",
        author: "Belal",
        date: "2026-12-29",
        parents: ["def5678", "ghi9012"],
        refs: ["HEAD -> work", "tag: v1"],
      },
      {
        hash: "def5678",
        shortHash: "def567",
        subject: "Base",
        author: "Belal",
        date: "2026-12-28",
        parents: [],
        refs: ["main"],
      },
      {
        hash: "ghi9012",
        shortHash: "ghi901",
        subject: "Feature",
        author: "Belal",
        date: "2026-12-28",
        parents: [],
        refs: ["feature"],
      },
    ],
    stashes: [{ index: 0, message: "wip" }],
    ...overrides,
  };
}
function render(state: any, diff?: any, extra: any = {}) {
  Object.assign(globalThis, {
    document: {
      createElement: (tag: string) => new FakeEl(tag),
      createElementNS: (_ns: string, tag: string) => new FakeEl(tag),
    },
    window: { prompt: () => null, confirm: () => true },
  });
  const actions: any[] = [];
  const container = new FakeEl("div");
  renderGitPanel(container as any, state, diff, undefined, false, "", {
    action: async (request: any) => void actions.push(request),
    openDiff: async () => {},
    closeDiff: () => {},
    refresh: async () => {},
    ...extra,
  });
  return { container, actions };
}

test("renders git panel clean and no-repo states", () => {
  const clean = render(gitState());
  assert.ok(texts(clean.container).includes("Working tree clean."));
  assert.ok(texts(clean.container).some((t) => t.includes("↑2")));
  const commit = findAll(clean.container, "button").find(
    (b) => b.className === "git-commit-main",
  );
  assert.equal(commit?.disabled, true);
  const noRepo = render(gitState({ isRepo: false }));
  assert.ok(
    texts(noRepo.container).includes("This workspace is not a git repository."),
  );
  const loading = render(undefined);
  assert.ok(texts(loading.container).includes("No git state yet."));
});

test("renders git panel dirty conflict detached states and panel actions", () => {
  const { container, actions } = render(
    gitState({
      detached: true,
      head: "abc123",
      files: [
        {
          path: "staged.ts",
          index: "M",
          worktree: " ",
          additions: 2,
          deletions: 1,
        },
        { path: "changed.ts", index: " ", worktree: "M" },
        { path: "new.md", index: "?", worktree: "?" },
        { path: "conflict.ts", index: "U", worktree: "U" },
      ],
    }),
    {
      path: "changed.ts",
      staged: false,
      original: "a",
      modified: "b",
      binary: false,
      hunks: [
        {
          path: "changed.ts",
          header: "@@",
          patch: "patch",
          additions: 1,
          deletions: 1,
        },
      ],
    },
  );
  const shown = texts(container);
  for (const expected of [
    "Merge Changes",
    "Staged Changes",
    "Changes",
    "Untracked",
    "U",
    "Graph",
    "Stash",
    "Diff: changed.ts",
  ])
    assert.ok(shown.includes(expected), expected);
  assert.ok(shown.some((t) => t.includes("HEAD (abc123)")));
  assert.ok(shown.some((t) => t.includes("↓1")));
  const buttons = findAll(container, "button");
  const click = (label: string, index = 0) =>
    buttons.filter((b) => b.title === label)[index]?.onclick?.();
  const box = findAll(container, "input")[0];
  box.value = "feat: git panel";
  click("Commit staged");
  click("Stage file", 1);
  click("Stage hunk");
  click("Fetch");
  assert.deepEqual(actions, [
    { action: "commit", message: "feat: git panel" },
    { action: "stage", path: "changed.ts" },
    { action: "stageHunk", path: "changed.ts", patch: "patch" },
    { action: "fetch" },
  ]);
});

test("git graph assigns merge parent to second lane", () => {
  const rows = gitGraphRows(gitState().history);
  assert.equal(rows[0].lane, 0);
  assert.deepEqual(rows[0].parentLanes, [0, 1]);
  assert.equal(rows[2].lane, 1);
  const rendered = render(gitState());
  assert.ok(texts(rendered.container).includes("Graph"));
  assert.ok(texts(rendered.container).includes("work"));
  assert.ok(findAll(rendered.container, "circle").length >= 3);
});


test("managed plan files hidden by default, shown on toggle, badge follows", () => {
  const files = [
    { path: "src/a.ts", index: " ", worktree: "M" },
    { path: ".continue/plans/p1/PLAN.md", index: "?", worktree: "?" },
    { path: "docs/PLAN.md", index: "?", worktree: "?" },
  ] as any;
  assert.deepEqual(visibleGitFiles(files, false).map((f: any) => f.path), [
    "src/a.ts",
    "docs/PLAN.md",
  ]);
  assert.equal(visibleGitFiles(files, true).length, 3);
  assert.equal(gitBadgeCount(gitState({ files })), 2);
  assert.equal(gitBadgeCount(gitState({ files }), true), 3);
  const hidden = render(gitState({ files }));
  assert.ok(!texts(hidden.container).includes(".continue/plans/p1"));
  assert.ok(texts(hidden.container).some((t) => /1 managed plan file hidden/.test(t)));
  const deleted: string[] = [];
  const shown = render(gitState({ files }), undefined, {
    showManagedPlans: true,
    deleteManagedPlan: async (path: string) => void deleted.push(path),
  });
  const trash = findAll(shown.container, "button").find(
    (b) => b.title === "Delete managed plan",
  );
  assert.ok(trash, "shown managed plan has a delete action");
  trash?.onclick?.();
  assert.deepEqual(deleted, [".continue/plans/p1/PLAN.md"]);
});
