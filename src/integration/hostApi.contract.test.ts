import assert from "node:assert/strict";
import test from "node:test";

const fetchCalls: any[] = [];
const sent: any[] = [];
const frameMessages: any[] = [];
const sockets: any[] = [];
let fetchOverride: ((path: string, init: any) => any) | null = null;
let wsResponder: (msg: any) => unknown = () => undefined;
let wsMode: "success" | "error" | "silent" = "success";

class FakeWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onopen: (() => void) | null = null;
  url: string;
  closed = false;
  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }
  send(text: string) {
    const msg = JSON.parse(text);
    sent.push(msg);
    if (wsMode === "silent") return;
    const content = wsResponder(msg);
    queueMicrotask(() =>
      this.onmessage?.({
        data: JSON.stringify({
          messageType: msg.messageType,
          messageId: msg.messageId,
          data:
            wsMode === "error"
              ? { status: "error", error: "config exploded" }
              : { done: true, content, status: "success" },
        }),
      }),
    );
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
}

function storage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}
const local = storage();
const session = storage();
const fakeFrame: any = {
  dataset: {},
  src: "",
  style: {},
  contentWindow: {
    postMessage: (message: any, origin: string) =>
      frameMessages.push({ message, origin }),
  },
  addEventListener() {},
  removeAttribute() {},
};

const reply = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

Object.assign(globalThis, {
  WebSocket: FakeWebSocket,
  localStorage: local,
  sessionStorage: session,
  location: {
    search: "",
    protocol: "http:",
    host: "127.0.0.1:3001",
    origin: "http://127.0.0.1:3001",
    pathname: "/",
  },
  history: { replaceState: () => {} },
  window: {
    prompt: () => null,
    addEventListener: () => {},
  },
  document: {
    getElementById: (id: string) => (id === "chat-frame" ? fakeFrame : null),
    body: { classList: { toggle() {} } },
    createElement: () => ({ click() {} }),
  },
  fetch: async (url: string, init: any = {}) => {
    const path = String(url);
    fetchCalls.push({
      path,
      method: init.method ?? "GET",
      body: init.body,
      headers: init.headers ?? {},
      signal: init.signal,
    });
    const overridden = fetchOverride?.(path, init);
    if (overridden) return overridden;
    if (path.endsWith("/api/workspaces") && (init.method ?? "GET") === "GET")
      return reply(200, {
        workspaces: [{ id: "ws1", path: "/workspace", name: "workspace" }],
      });
    if (path.endsWith("/api/capabilities")) return reply(200, {});
    if (path.startsWith("/api/folders"))
      return reply(200, { root: "/", path: "/tmp", parent: "/", entries: [] });
    if (path.endsWith("/api/logs")) return reply(200, { logs: "log line" });
    if (path.endsWith("/api/tools-status")) return reply(200, { tools: [] });
    if (path.includes("/api/ollama/parallel"))
      return reply(200, { scope: "global scope", settings: { parallelSlots: 2, maxLoadedModels: 1, contextWarningTokens: 0 } });
    if (path.includes("/terminal") && path.endsWith("/terminal"))
      return reply(200, { id: "term1" });
    if (path.includes("/output?offset="))
      return reply(200, { data: "out", offset: 3, exited: null });
    if (path.endsWith("/git")) return reply(200, { ok: true });
    if (path.endsWith("/shell/cancel"))
      return reply(200, { cancelled: true });
    if (path.includes("/files?path="))
      return reply(200, { entries: [{ name: "a.ts", isDir: false }] });
    if (path.includes("/file?path="))
      return reply(200, { ok: true, content: "file body" });
    return reply(200, { ok: true });
  },
});

const { createHostApi } = await import("./hostApi.ts");

function makeHost(activeId = "ws1") {
  fetchCalls.length = 0;
  sent.length = 0;
  frameMessages.length = 0;
  sockets.length = 0;
  fetchOverride = null;
  wsResponder = () => undefined;
  wsMode = "success";
  local.map.clear();
  session.map.clear();
  local.setItem("akho.activeWorkspace", activeId);
  return createHostApi();
}

test("contract: HTTP error shape pins plain, capability, status-only, non-JSON", async () => {
  const host = makeHost();
  fetchOverride = () => reply(500, { error: "disk full" });
  await assert.rejects(host.browseFolders("/tmp"), /^Error: disk full$/);
  fetchOverride = () =>
    reply(501, { error: "no channel", capability: "git.push" });
  await assert.rejects(
    host.browseFolders("/tmp"),
    /^Error: git\.push deferred \(501\): no channel$/,
  );
  fetchOverride = () => reply(502, {});
  await assert.rejects(host.browseFolders("/tmp"), /^Error: backend 502$/);
  fetchOverride = () => ({
    ok: false,
    status: 503,
    json: async () => {
      throw new Error("not json");
    },
  });
  await assert.rejects(host.browseFolders("/tmp"), /^Error: backend 503$/);
});

test("contract: stale workspace 404 reloads and retries once on the new id", async () => {
  const host = makeHost("wsOld");
  let fileCalls = 0;
  fetchOverride = (path) => {
    if (path.includes("/api/workspaces/wsOld/files")) {
      fileCalls++;
      return reply(404, { error: "unknown workspace" });
    }
    if (path.includes("/api/workspaces/wsNew/files")) {
      fileCalls++;
      return reply(200, { entries: [{ name: "retried.ts", isDir: false }] });
    }
    if (path.endsWith("/api/workspaces"))
      return reply(200, {
        workspaces: [{ id: "wsNew", path: "/new", name: "new" }],
      });
    return null;
  };
  assert.deepEqual(await host.list("src"), [{ name: "retried.ts", isDir: false }]);
  assert.equal(fileCalls, 2);
  assert.ok(fetchCalls.some((c) => c.path.endsWith("/api/workspaces")));
});

test("contract: timed request aborts with label and seconds, other fetch errors pass through", async (t) => {
  const host = makeHost();
  fetchOverride = (_path, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () =>
        reject(new Error("aborted")),
      );
    });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = assert.rejects(
    host.sshHosts(),
    /SSH status timed out after 10s/,
  );
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(10000);
  await pending;
  t.mock.timers.reset();
  assert.ok(fetchCalls[0].signal instanceof AbortSignal);
  const boom = new TypeError("network down");
  fetchOverride = () => Promise.reject(boom);
  await assert.rejects(host.connectSsh("gpu-box"), (error) => error === boom);
});

test("contract: workspace and files requests pin method, path, body", async () => {
  const host = makeHost();
  await host.projects();
  assert.deepEqual(
    await host.browseFolders("/tmp/a b"),
    { root: "/", path: "/tmp", parent: "/", entries: [] },
  );
  assert.deepEqual(await host.list("src"), [{ name: "a.ts", isDir: false }]);
  assert.equal(await host.read("src/a.ts"), "file body");
  await host.write("src/a.ts", "next");
  await host.renameFile("src/a.ts", "src/b.ts");
  await host.deleteFile("src/b.ts");
  const seen = fetchCalls.map((c) => `${c.method} ${c.path}`);
  assert.ok(seen.includes("GET /api/workspaces"));
  assert.ok(seen.includes("GET /api/folders?path=%2Ftmp%2Fa%20b"));
  assert.ok(seen.includes("GET /api/workspaces/ws1/files?path=src"));
  assert.ok(seen.includes("GET /api/workspaces/ws1/file?path=src%2Fa.ts"));
  assert.ok(seen.includes("PUT /api/workspaces/ws1/file?path=src%2Fa.ts"));
  assert.ok(seen.includes("PATCH /api/workspaces/ws1/file?path=src%2Fa.ts"));
  assert.ok(seen.includes("DELETE /api/workspaces/ws1/file?path=src%2Fb.ts"));
  assert.equal(
    fetchCalls.find((c) => c.method === "PUT").body,
    JSON.stringify({ content: "next" }),
  );
  assert.equal(
    fetchCalls.find((c) => c.method === "PATCH").body,
    JSON.stringify({ newPath: "src/b.ts" }),
  );
  assert.ok(
    fetchCalls.every((c) => c.headers["content-type"] === "application/json"),
  );
  await host.closeProject("ws1");
  assert.ok(seen.concat(fetchCalls.map((c) => `${c.method} ${c.path}`)).includes("DELETE /api/workspaces"));
  assert.equal(sockets[0].closed, true);
});

test("contract: git, shell, terminal, logs, tools, legacy ollama parallel requests", async () => {
  const host = makeHost();
  await host.projects();
  assert.deepEqual(await host.git({ action: "state" }), { ok: true });
  assert.equal(await host.shellCancel("run9"), true);
  assert.deepEqual(await host.terminalCreate(80, 24), { id: "term1" });
  await host.terminalInput("term1", "ls\n");
  assert.deepEqual(await host.terminalOutput("term1", 3), {
    data: "out",
    offset: 3,
    exited: null,
  });
  await host.terminalResize("term1", 100, 30);
  await host.terminalKill("term1");
  assert.equal(await host.readLogs(), "log line");
  assert.deepEqual(await host.toolsStatus(), { tools: [] });
  await host.ollamaParallel("global scope");
  await host.saveOllamaParallel({ scope: "global scope", parallelSlots: 2, maxLoadedModels: 1, contextWarningTokens: 0 });
  const seen = fetchCalls.map((c) => `${c.method} ${c.path} ${c.body ?? ""}`);
  assert.ok(seen.some((s) => s.startsWith('POST /api/workspaces/ws1/git {"action":"state"}')));
  assert.ok(seen.some((s) => s.startsWith('POST /api/workspaces/ws1/shell/cancel {"runId":"run9"}')));
  assert.ok(seen.some((s) => s.startsWith('POST /api/workspaces/ws1/terminal {"cols":80,"rows":24}')));
  assert.ok(seen.some((s) => s.startsWith('POST /api/workspaces/ws1/terminal/term1/input {"data":"ls\\n"}')));
  assert.ok(seen.some((s) => s.startsWith("GET /api/workspaces/ws1/terminal/term1/output?offset=3")));
  assert.ok(seen.some((s) => s.startsWith('POST /api/workspaces/ws1/terminal/term1/resize {"cols":100,"rows":30}')));
  assert.ok(seen.some((s) => s.startsWith("POST /api/workspaces/ws1/terminal/term1/kill {}")));
  assert.ok(seen.some((s) => s.startsWith("GET /api/logs")));
  assert.ok(seen.some((s) => s.startsWith("GET /api/tools-status")));
  assert.ok(seen.some((s) => s.startsWith("GET /api/ollama/parallel?scope=global%20scope")));
  assert.ok(seen.some((s) => s.startsWith("POST /api/ollama/parallel ")));
  assert.deepEqual(await host.listPlaintextSecrets(), []);
  await assert.rejects(
    host.migratePlaintextSecret("x"),
    /secret migration: akho-backend has no endpoint for this yet \(no secret store route in akho-backend\)\. Nothing was changed\./,
  );
});

test("contract: readLogs falls back when the endpoint fails", async () => {
  const host = makeHost();
  fetchOverride = (path) =>
    path.endsWith("/api/logs") ? reply(500, { error: "gone" }) : null;
  assert.equal(await host.readLogs(), "No backend log entries yet.");
});

test("contract: WebSocket envelopes pin type, id, schema, workspace, data", async () => {
  const host = makeHost();
  await host.projects();
  assert.equal(sockets[0].url, "ws://127.0.0.1:3001/ws?workspace=ws1");
  host.fileEdited("ws1", { path: "a.ts" });
  host.tabChanged("ws1", "opened", "file:///workspace/a.ts");
  host.tabChanged("ws1", "closed", "file:///workspace/a.ts");
  host.settleDiff(true, { sessionId: "s1", txId: "t1", workspaceId: "ws1" });
  host.reviewDiff({ sessionId: "s1", txId: "t1", workspaceId: "ws1", content: "x" });
  assert.deepEqual(
    sent.map((m) => [m.messageType, m.data]),
    [
      ["files/smallEdit", { path: "a.ts" }],
      ["files/opened", { filepath: "file:///workspace/a.ts" }],
      ["files/closed", { filepath: "file:///workspace/a.ts" }],
      ["desktop/settleReview", { accept: true, sessionId: "s1", txId: "t1", workspaceId: "ws1" }],
      ["editTx/review", { sessionId: "s1", txId: "t1", workspaceId: "ws1", content: "x" }],
    ],
  );
  for (const msg of sent) {
    assert.equal(typeof msg.messageId, "string");
    assert.ok(msg.messageId.length > 0);
    assert.equal(msg.schemaVersion, 1);
    assert.equal(msg.workspaceId, "ws1");
  }
});

test("contract: WebSocket dispatch routes host-prefixed events and context replies", async () => {
  const host = makeHost();
  const seen: any[] = [];
  host.onPlanState((s) => seen.push(["plan", s]));
  host.onModelState((s) => seen.push(["model", s]));
  host.onApplyState((s) => seen.push(["apply", s]));
  host.onOpenFile((f) => seen.push(["open", f]));
  host.onInsertText((text) => seen.push(["insert", text]));
  host.onCommand((c) => seen.push(["command", c]));
  host.onFilesChanged((dir) => seen.push(["files", dir]));
  host.onContextRequest((id, query) => ({ terminal: `${id}:${query.kind}` }) as any);
  await host.projects();
  const socket = sockets[0];
  const push = (messageType: string, data: any, messageId = "evt1") =>
    socket.onmessage({ data: JSON.stringify({ messageType, messageId, data }) });
  socket.onmessage({ data: "not json" });
  push("host/planState", { sessionId: "s1" });
  push("host/modelState", { roles: {} });
  push("host/applyState", { streamId: "a1", status: "done" });
  push("openFile", { filepath: "a.ts" });
  push("host/insertText", "hello");
  push("host/command", "save");
  push("files/changed", { dir: "src" });
  push("files/changed", {});
  push("desktop/context", { kind: "terminal" }, "ctx1");
  assert.deepEqual(seen, [
    ["plan", { sessionId: "s1" }],
    ["model", { roles: {} }],
    ["apply", { streamId: "a1", status: "done" }],
    ["open", { filepath: "a.ts" }],
    ["insert", "hello"],
    ["command", "save"],
    ["files", "src"],
    ["files", "."],
  ]);
  const replyMsg = sent[sent.length - 1];
  assert.equal(replyMsg.messageType, "desktop/context");
  assert.equal(replyMsg.messageId, "ctx1");
  assert.deepEqual(replyMsg.data, { terminal: "ws1:terminal" });
  assert.equal(replyMsg.schemaVersion, 1);
});

test("contract: pending envelope unwraps content, error status rejects, timeout rejects", async (t) => {
  const host = makeHost();
  await host.projects();
  wsResponder = (msg) =>
    msg.messageType === "config/testCustomProvider"
      ? { ok: true, models: ["m1"] }
      : undefined;
  assert.deepEqual(await host.ollamaStatus("http://127.0.0.1:11434"), {
    url: "http://127.0.0.1:11434",
    models: ["m1"],
  });
  const probe = sent.find((m) => m.messageType === "config/testCustomProvider");
  assert.deepEqual(probe.data, {
    apiBase: "http://127.0.0.1:11434/v1",
    provider: "ollama",
  });
  wsMode = "error";
  await assert.rejects(host.settings(), /^Error: config exploded$/);
  wsMode = "silent";
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = host.ollamaStatus("http://127.0.0.1:11434");
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(15000);
  assert.deepEqual(await pending, {
    url: "http://127.0.0.1:11434",
    models: null,
  });
  t.mock.timers.reset();
});

test("contract: complete sends autocomplete envelope, disconnected resolves empty", async () => {
  const host = makeHost();
  const input: any = {
    isUntitledFile: false,
    completionId: "c1",
    filepath: "a.ts",
    pos: { line: 1, character: 2 },
    recentlyVisitedRanges: [],
    recentlyEditedRanges: [],
  };
  assert.deepEqual(await host.complete("ws1", input), []);
  await host.projects();
  wsResponder = () => [{ text: "suggestion" }];
  assert.deepEqual(await host.complete("ws1", input), [{ text: "suggestion" }]);
  const msg = sent.find((m) => m.messageType === "autocomplete/complete");
  assert.deepEqual(msg.data, input);
  assert.equal(msg.schemaVersion, 1);
  assert.equal(msg.workspaceId, "ws1");
});

test("contract: legacy chat bridge keeps postMessage shapes and visibility", async () => {
  const host = makeHost();
  frameMessages.length = 0;
  host.sendToChat("navigateTo", { path: "/config" });
  host.setChatVisible(false);
  assert.equal(fakeFrame.style.visibility, "hidden");
  host.setChatVisible(true);
  assert.equal(fakeFrame.style.visibility, "");
  host.layout({ x: 0, y: 0, width: 100, height: 100 });
  assert.deepEqual(
    frameMessages.map((entry) => entry.message),
    [
      { type: "akho/chat", messageType: "navigateTo", data: { path: "/config" } },
      { type: "akho/setChatVisible", visible: false },
      { type: "akho/setChatVisible", visible: true },
    ],
  );
  assert.ok(frameMessages.every((entry) => entry.origin === "http://127.0.0.1:3001"));
  assert.equal(host.platform, "web");
  host.popupMenu("menu", 1, 2);
  host.watchDirs(["src"]);
});
