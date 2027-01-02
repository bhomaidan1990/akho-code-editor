import assert from "node:assert/strict";
import test from "node:test";

const sent: any[] = [];
const fetchCalls: any[] = [];
const replaced: string[] = [];
const prompts: string[] = [];
let unauthorized = false;
let localInference: any = {
  provider: "llamarack",
  apiBase: "http://inference:8888/v1/",
  hasKey: true,
  secretName: "LOCAL_INFERENCE_API_KEY",
  secretRef: "${{ secrets.LOCAL_INFERENCE_API_KEY }}",
  models: ["local-model"],
};
let currentWorkspace: any = { id: "ws1", path: "/workspace", name: "workspace" };
let responder: (msg: any) => unknown = () => undefined;
let sshConnectModels: any = ["remote-model"];
let sshStatusHosts: any = [{ host: "gpu-box", connected: false, models: [] }];
let sshConnectReply: any = null;
const windowListeners: Record<string, ((event: any) => void)[]> = {};
const frameMessages: any[] = [];
const fakeFrame: any = {
  dataset: {},
  src: "",
  contentWindow: {
    postMessage: (message: any) => frameMessages.push(message),
  },
  listeners: {} as Record<string, (() => void)[]>,
  addEventListener(type: string, handler: () => void) {
    (this.listeners[type] ??= []).push(handler);
  },
};

class FakeWebSocket {
  static OPEN = 1;
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
  }
  send(text: string) {
    const msg = JSON.parse(text);
    sent.push(msg);
    const content = responder(msg);
    queueMicrotask(() =>
      this.onmessage?.({
        data: JSON.stringify({
          messageType: msg.messageType,
          messageId: msg.messageId,
          data: { done: true, content, status: "success" },
        }),
      }),
    );
  }
  close() {}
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
local.setItem("akho.activeWorkspace", "ws1");
local.setItem("akho.token", "legacy-token");

Object.assign(globalThis, {
  WebSocket: FakeWebSocket,
  localStorage: local,
  sessionStorage: session,
  location: {
    search: "?token=url-token",
    protocol: "http:",
    host: "127.0.0.1:3001",
    origin: "http://127.0.0.1:3001",
    pathname: "/",
  },
  history: {
    replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url),
  },
  window: {
    prompt: (message: string) => {
      prompts.push(message);
      return null;
    },
    parent: { postMessage: () => {} },
    addEventListener: (type: string, handler: (event: any) => void) => {
      (windowListeners[type] ??= []).push(handler);
    },
  },
  document: {
    getElementById: (id: string) => (id === "chat-frame" ? fakeFrame : null),
    body: { classList: { toggle() {} } },
  },
  fetch: async (url: string, init: any = {}) => {
    const path = String(url);
    fetchCalls.push({ path, method: init.method ?? "GET", body: init.body, headers: init.headers ?? {} });
    const reply = (status: number, body: unknown) => ({
      ok: status < 300,
      status,
      json: async () => body,
    });
    if (unauthorized) return reply(401, { error: "unauthorized" });
    if (path.endsWith("/api/capabilities")) {
      return reply(200, {
        fileRename: true,
        fileDelete: true,
        fileBinary: ["png", "jpg", "jpeg", "gif", "webp", "pdf"],
        git: {
          actions: [
            "state",
            "diff",
            "commitDiff",
            "stage",
            "unstage",
            "stageHunk",
            "unstageHunk",
            "commit",
            "switchBranch",
          ],
          deferred: [
            "discard",
            "deleteUntracked",
            "discardHunk",
            "fetch",
            "pull",
            "push",
            "stashPush",
            "stashApply",
            "stashPop",
            "stashDrop",
          ],
          reason:
            "Destructive and network git actions need a native confirmation and credential channel the HTTP API does not have.",
        },
        shell: {
          argv: true,
          rawShell: false,
          cancel: true,
          reason:
            "Raw shell and destructive argv need per-run native confirmation; the HTTP API has no such channel.",
        },
        ssh: {
          status: false,
          connect: false,
          reason:
            "SSH tunnels stay host-side; the backend container holds no user SSH keys or agent.",
        },
        ...(localInference ? { localInference } : {}),
      });
    }
    if (path.endsWith("/api/ollama/health")) {
      return reply(200, {
        ok: true,
        url: "http://host.docker.internal:11434",
        models: ["live-model"],
      });
    }
    if (path.endsWith("/api/secrets")) {
      return reply(201, { ok: true, names: ["CUSTOM_X_000000_API_KEY"] });
    }
    if (path.endsWith("/api/ssh/status")) {
      return reply(200, {
        capability: true,
        hosts: sshStatusHosts,
      });
    }
    if (path.endsWith("/api/ssh/connect")) {
      if (sshConnectReply)
        return reply(sshConnectReply.status ?? 200, sshConnectReply.body);
      return reply(200, {
        ok: true,
        host: "gpu-box",
        provider: "llamarack",
        remotePort: 8888,
        connected: true,
        models: sshConnectModels,
        inferenceUrl: "http://127.0.0.1:18250/v1/",
      });
    }
    if (path.includes("/binary?path=")) {
      const isPdf = path.includes(".pdf");
      return reply(200, {
        contentType: isPdf ? "application/pdf" : "image/png",
        size: 4,
        base64: Buffer.from(isPdf ? "%PDF" : [0x89, 0x50, 0x4e, 0x47]).toString(
          "base64",
        ),
      });
    }
    if (path.endsWith("/git")) {
      const body = JSON.parse(init.body);
      if (body.action === "push")
        return reply(501, {
          ok: false,
          error: "deferred",
          capability: "git.push",
        });
      return reply(200, {
        ok: true,
        state: { isRepo: true, branch: "work", files: [] },
      });
    }
    if (path.endsWith("/shell/argv"))
      return reply(202, { runId: "run1", kind: "argv" });
    if (path.endsWith("/shell/cancel")) return reply(200, { cancelled: true });
    if (path.includes("/shell/run1")) {
      return reply(200, {
        done: true,
        ok: true,
        outcome: {
          exitCode: 0,
          stdout: "shell-ok\n",
          stderr: "",
          durationMs: 5,
        },
      });
    }
    if (path.includes("/file?path=")) return reply(200, { ok: true });
    if (path.endsWith("/api/workspaces") && init.method === "POST") {
      const body = JSON.parse(init.body);
      const name = String(body.path).split("/").filter(Boolean).pop();
      const workspace = {
        id: "ws2",
        path: body.path,
        hostPath: body.path,
        displayPath: body.path,
        name,
      };
      currentWorkspace = workspace;
      return reply(201, { workspace, workspaces: [workspace] });
    }
    if (path.endsWith("/api/workspaces") && init.method === "DELETE") {
      currentWorkspace = null;
      return reply(200, { ok: true, workspaces: [] });
    }
    return reply(200, {
      workspaces: currentWorkspace ? [currentWorkspace] : [],
    });
  },
});

const { createHostApi } = await import("./hostApi.ts");

test("backend credentials are proxy-injected and never exposed to browser JavaScript", async () => {
  fetchCalls.length = 0;
  prompts.length = 0;
  const host = createHostApi();
  await host.info();
  assert.equal(local.map.has("akho.token"), false);
  assert.equal(session.map.has("akho.token"), false);
  assert.ok(replaced.some((u) => !u.includes("url-token")));
  assert.ok(fetchCalls.length > 0);
  assert.ok(fetchCalls.every((call) => !Object.keys(call.headers).some((key) => key.toLowerCase() === "authorization")));
  unauthorized = true;
  await assert.rejects(host.info(), /unauthorized/);
  unauthorized = false;
  assert.equal(prompts.length, 0);
});

test("settings maps backend custom provider models", async () => {
  fetchCalls.length = 0;
  local.removeItem("akho.ollamaUrl");
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? [
          {
            name: "Local",
            model: "AUTODETECT",
            provider: "llamarack",
            apiBase: "http://inference:8888/v1/",
            hasKey: true,
          },
        ]
      : undefined;
  const host = createHostApi();
  const info = await host.settings();
  assert.equal(info.providers.length, 1);
  assert.equal(info.providers[0].title, "LlamaRack / llama.cpp");
  assert.equal(info.providers[0].provider, "llamarack");
  assert.deepEqual(info.providers[0].models, []);
  assert.equal(info.providers[0].apiBase, "http://inference:8888/v1/");
  assert.equal((info.providers[0] as any).local, true);
  assert.equal(info.ollamaUrl, "");
  assert.equal((info as any).localInference.apiBase, "http://inference:8888/v1");
  assert.equal((info as any).localInference.hasKey, true);
  assert.ok(!fetchCalls.some((c) => c.path.endsWith("/api/ollama/health")));
});

test("empty stored ollama URL has no Ollama fallback", async () => {
  fetchCalls.length = 0;
  local.setItem("akho.ollamaUrl", "");
  responder = () => [];
  const host = createHostApi();
  const info = await host.settings();
  assert.equal(info.ollamaUrl, "");
  assert.ok(!fetchCalls.some((c) => c.path.endsWith("/api/ollama/health")));
  assert.equal(info.canStoreKeys, true);
  await assert.rejects(host.setOllama(""), /valid http/);
  local.removeItem("akho.ollamaUrl");
});

test("ollamaStatus probes backend testCustomProvider at /v1", async () => {
  responder = (msg) => {
    if (msg.messageType === "config/testCustomProvider") {
      assert.equal(msg.data.apiBase, "http://127.0.0.1:11435/v1");
      assert.equal("apiKey" in msg.data, false);
      return { ok: true, models: ["a", "b"] };
    }
    return undefined;
  };
  const host = createHostApi();
  const status = await host.ollamaStatus("http://127.0.0.1:11435");
  assert.deepEqual(status.models, ["a", "b"]);
});

test("saveProvider stores cloud key in backend secret store, config gets only a reference", async () => {
  sent.length = 0;
  fetchCalls.length = 0;
  responder = (msg) =>
    msg.messageType === "config/addCustomProviderModel"
      ? { added: true, name: msg.data.name, hasKey: true }
      : undefined;
  const host = createHostApi();
  const result = await host.saveProvider({
    provider: "openai",
    title: "X",
    models: ["m"],
    apiBase: "https://api.example.com/v1",
    apiKey: "sk-secret",
  });
  assert.equal(result.hasKey, true);
  assert.equal(JSON.stringify(sent).includes("sk-secret"), false);
  assert.ok(JSON.stringify(sent).includes("secrets.CUSTOM_X_"));
  assert.ok(
    fetchCalls.some(
      (call) =>
        call.path.endsWith("/api/secrets") &&
        String(call.body).includes("sk-secret"),
    ),
  );
});

test("ollamaStatus without explicit address does not probe Ollama, ssh hosts publish no models while disconnected", async () => {
  fetchCalls.length = 0;
  local.removeItem("akho.ollamaUrl");
  const host = createHostApi();
  const status = await host.ollamaStatus();
  assert.equal(status.url, "");
  assert.equal(status.models, null);
  assert.ok(!fetchCalls.some((c) => c.path.endsWith("/api/ollama/health")));
  assert.deepEqual(await host.sshHosts(), [
    { host: "gpu-box", connected: false, models: [] },
  ]);
});

test("saveProvider without key adds custom provider model", async () => {
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/addCustomProviderModel"
      ? { added: true, name: msg.data.name, hasKey: false }
      : undefined;
  const host = createHostApi();
  const result = await host.saveProvider({
    provider: "openai",
    title: "Local",
    models: ["m1"],
    apiBase: "http://127.0.0.1:11434/v1",
  });
  assert.equal(result.persisted, true);
  const add = sent.find(
    (m) => m.messageType === "config/addCustomProviderModel",
  );
  assert.equal(add.data.model, "m1");
  assert.equal(add.data.provider, "openai");
});

test("rename and delete wire to PATCH and DELETE file", async () => {
  fetchCalls.length = 0;
  const host = createHostApi();
  await host.renameFile("a b.txt", "c.txt");
  await host.deleteFile("c.txt");
  const patch = fetchCalls.find((c) => c.method === "PATCH");
  assert.match(patch.path, /\/api\/workspaces\/ws1\/file\?path=a%20b\.txt$/);
  assert.deepEqual(JSON.parse(patch.body), { newPath: "c.txt" });
  const del = fetchCalls.find((c) => c.method === "DELETE");
  assert.match(del.path, /file\?path=c\.txt$/);
});

test("image and pdf wire to binary endpoint", async () => {
  const host = createHostApi();
  const image = await host.readImage("img.png");
  assert.match(image.dataUrl, /^data:image\/png;base64,/);
  assert.equal(image.size, 4);
  const pdf = await host.readPdf("doc.pdf");
  assert.equal(new TextDecoder().decode(pdf), "%PDF");
});

test("git local actions wire, deferred actions return 501 reason without calling git", async () => {
  fetchCalls.length = 0;
  const host = createHostApi();
  const state = await host.git({ action: "state" });
  assert.equal(state.ok, true);
  assert.equal(state.state?.branch, "work");
  const local: any[] = [
    { action: "stage", path: "a.ts" },
    { action: "unstage", path: "a.ts" },
    { action: "diff", path: "a.ts", staged: false },
    { action: "stageHunk", path: "a.ts", patch: "patch" },
    { action: "unstageHunk", path: "a.ts", patch: "patch" },
    { action: "commit", message: "feat: git" },
    { action: "switchBranch", name: "work" },
    { action: "commitDiff", hash: "abc123" },
  ];
  for (const request of local) {
    const result = await host.git(request);
    assert.equal(result.ok, true, request.action);
  }
  assert.deepEqual(
    fetchCalls
      .filter((c) => c.path.endsWith("/git"))
      .map((c) => JSON.parse(c.body).action),
    ["state", ...local.map((r) => r.action)],
  );
  const before = fetchCalls.filter((c) => c.path.endsWith("/git")).length;
  const deferred: any[] = [
    { action: "discard", path: "a.ts", confirm: true },
    { action: "deleteUntracked", path: "a.ts", confirm: true },
    { action: "discardHunk", path: "a.ts", patch: "patch", confirm: true },
    { action: "fetch" },
    { action: "pull" },
    { action: "push" },
    { action: "stashPush", message: "wip" },
    { action: "stashApply", index: 0 },
    { action: "stashPop", index: 0, confirm: true },
    { action: "stashDrop", index: 0, confirm: true },
  ];
  for (const request of deferred) {
    const result = await host.git(request);
    assert.equal(result.ok, false, request.action);
    assert.match(
      result.message ?? "",
      new RegExp(`git ${request.action} deferred \\(501\\)`),
    );
  }
  assert.equal(
    fetchCalls.filter((c) => c.path.endsWith("/git")).length,
    before,
  );
});

test("shell argv wires start poll cancel, raw shell is deferred 501", async () => {
  const host = createHostApi();
  const started: string[] = [];
  host.onShellStarted(({ runId }) => started.push(runId));
  const outcome = await host.shellRunArgv({
    executable: "node",
    args: ["-e", "1"],
  });
  assert.deepEqual(started, ["run1"]);
  assert.equal(outcome.exitCode, 0);
  assert.match(outcome.stdout ?? "", /shell-ok/);
  assert.equal(await host.shellCancel("run1"), true);
  await assert.rejects(
    host.shellRunRawShell({ command: "ls" }),
    /shell\.raw deferred \(501\).*Nothing was run/,
  );
});

test("ssh connect tunnels on explicit request and disconnects", async () => {
  fetchCalls.length = 0;
  const host = createHostApi();
  await host.setSshConnected("gpu-box", true);
  await host.setSshConnected("gpu-box", false);
  const bodies = fetchCalls
    .filter((c) => c.path.endsWith("/api/ssh/connect"))
    .map((c) => JSON.parse(c.body));
  assert.deepEqual(bodies, [
    { host: "gpu-box", disconnect: false },
    { host: "gpu-box", disconnect: true },
  ]);
});

test("saveProvider local LlamaRack empty endpoint and models uses backend local inference AUTODETECT", async () => {
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/testCustomProvider"
      ? { ok: true, models: ["local-model"] }
      : msg.messageType === "config/addCustomProviderModel"
        ? { added: true, name: msg.data.name, hasKey: true }
        : undefined;
  const host = createHostApi();
  const result = await host.saveProvider({
    provider: "llamarack",
    title: "LlamaRack / llama.cpp",
    models: [],
    apiBase: "",
  });
  assert.equal(result.persisted, true);
  assert.equal(result.hasKey, true);
  const probe = sent.find((m) => m.messageType === "config/testCustomProvider");
  assert.equal(probe.data.apiBase, "http://inference:8888/v1");
  assert.equal(probe.data.provider, "llamarack");
  assert.equal(probe.data.secretRef, "${{ secrets.LOCAL_INFERENCE_API_KEY }}");
  const add = sent.find((m) => m.messageType === "config/addCustomProviderModel");
  assert.equal(add.data.provider, "llamarack");
  assert.equal(add.data.model, "AUTODETECT");
  assert.equal(add.data.apiBase, "http://inference:8888/v1");
  assert.equal(add.data.secretName, "LOCAL_INFERENCE_API_KEY");
  assert.equal(add.data.secretRef, "${{ secrets.LOCAL_INFERENCE_API_KEY }}");
});

test("saveProvider local LlamaRack old loopback default migrates to backend endpoint", async () => {
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/addCustomProviderModel"
      ? { added: true, name: msg.data.name, hasKey: true }
      : undefined;
  const host = createHostApi();
  await host.saveProvider({
    provider: "llamarack",
    title: "LlamaRack / llama.cpp",
    models: ["local-model"],
    apiBase: "http://127.0.0.1:8888/v1/",
  });
  const add = sent.find((m) => m.messageType === "config/addCustomProviderModel");
  assert.equal(add.data.apiBase, "http://inference:8888/v1");
  assert.equal(add.data.provider, "llamarack");
});

test("saveProvider local LlamaRack empty endpoint without backend contract fails closed", async () => {
  sent.length = 0;
  localInference = null;
  try {
    const host = createHostApi();
    await assert.rejects(
      host.saveProvider({ provider: "llamarack", title: "Local", models: [], apiBase: "" }),
      /backend local inference/,
    );
    assert.ok(!sent.some((m) => m.messageType === "config/addCustomProviderModel"));
  } finally {
    localInference = {
      provider: "llamarack",
      apiBase: "http://inference:8888/v1/",
      hasKey: true,
      secretName: "LOCAL_INFERENCE_API_KEY",
      secretRef: "${{ secrets.LOCAL_INFERENCE_API_KEY }}",
      models: ["local-model"],
    };
  }
});

test("saveProvider explicit legacy Ollama empty models registers AUTODETECT", async () => {
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/testCustomProvider"
      ? { ok: true, models: ["legacy-model"] }
      : msg.messageType === "config/addCustomProviderModel"
        ? { added: true, name: msg.data.name, hasKey: false }
        : undefined;
  const host = createHostApi();
  await host.saveProvider({
    provider: "ollama",
    title: "Ollama (legacy)",
    models: [],
    apiBase: "http://legacy-host:11434",
  });
  const add = sent.find((m) => m.messageType === "config/addCustomProviderModel");
  assert.equal(add.data.provider, "ollama");
  assert.equal(add.data.model, "AUTODETECT");
  assert.equal(add.data.apiBase, "http://legacy-host:11434/v1");
  local.removeItem("akho.ollamaUrl");
});

test("saveProvider local LlamaRack updates old loopback entry instead of duplicating", async () => {
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? [
          {
            name: "LlamaRack / llama.cpp",
            model: "old-model",
            provider: "llamarack",
            apiBase: "http://127.0.0.1:8888/v1/",
            hasKey: false,
          },
        ]
      : msg.messageType === "config/testCustomProvider"
        ? { ok: true, models: ["local-model"] }
        : msg.messageType === "config/updateCustomProviderModel"
          ? { updated: true }
          : undefined;
  const host = createHostApi();
  await host.saveProvider({
    provider: "llamarack",
    title: "LlamaRack / llama.cpp",
    models: [],
    apiBase: "",
  });
  assert.ok(!sent.some((m) => m.messageType === "config/addCustomProviderModel"));
  const update = sent.find(
    (m) => m.messageType === "config/updateCustomProviderModel",
  );
  assert.equal(update.data.original.apiBase, "http://127.0.0.1:8888/v1/");
  assert.equal(update.data.apiBase, "http://inference:8888/v1");
  assert.equal(update.data.model, "AUTODETECT");
  assert.equal(update.data.provider, "llamarack");
});

test("testProvider local entry sends provider and backend secret reference", async () => {
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? [
          {
            name: "Local",
            model: "AUTODETECT",
            provider: "llamarack",
            apiBase: "http://inference:8888/v1",
            hasKey: true,
          },
        ]
      : msg.messageType === "config/testCustomProvider"
        ? { ok: true, models: ["local-model"] }
        : undefined;
  const host = createHostApi();
  const info = await host.settings();
  assert.deepEqual((info as any).localInference.models, ["local-model"]);
  const result = await host.testProvider(info.providers[0].id);
  assert.equal(result.ok, true);
  const probe = sent.find((m) => m.messageType === "config/testCustomProvider");
  assert.equal(probe.data.provider, "llamarack");
  assert.equal(probe.data.secretRef, "${{ secrets.LOCAL_INFERENCE_API_KEY }}");
});

test("saveProvider SSH defaults to LlamaRack 8888 and accepts inferenceUrl", async () => {
  fetchCalls.length = 0;
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? []
      : msg.messageType === "config/addCustomProviderModel"
        ? { added: true, name: msg.data.name, hasKey: false }
        : undefined;
  const host = createHostApi();
  const result = await host.saveProvider({
    title: "gpu-box",
    ssh: { mode: "managed", host: "gpu-box", autoConnect: false },
  });
  assert.ok(result.warning);
  assert.match(result.warning, /SSH tunnel connected, 1 models/);
  const body = JSON.parse(
    fetchCalls.find((c) => c.path.endsWith("/api/ssh/connect")).body,
  );
  assert.equal(body.provider, "llamarack");
  assert.equal(body.remotePort, 8888);
  const add = sent.find(
    (m) => m.messageType === "config/addCustomProviderModel",
  );
  assert.equal(add.data.provider, "llamarack");
  assert.equal(add.data.apiBase, "http://127.0.0.1:18250/v1/");
  assert.equal(add.data.originName, "gpu-box");
});

test("closing the last folder stays closed on reload of the workspace list", async () => {
  local.setItem("akho.activeWorkspace", "ws1");
  const host = createHostApi();
  assert.equal((await host.projects()).activeId, "ws1");
  await host.closeProject("ws1");
  const closed = await host.projects();
  assert.equal(closed.activeId, null);
  assert.deepEqual(closed.projects, []);
  assert.equal(local.map.has("akho.activeWorkspace"), false);
  currentWorkspace = { id: "ws1", path: "/workspace", name: "workspace" };
  await host.activate("ws1");
  assert.equal((await host.projects()).activeId, "ws1");
  await host.activate(null);
  assert.equal((await host.projects()).activeId, null);
  local.setItem("akho.activeWorkspace", "ws1");
  local.removeItem("akho.noActiveWorkspace");
  local.removeItem("akho.closedWorkspaces");
});

test("opening a folder replaces the single open folder and keeps recent history", async () => {
  local.setItem("akho.activeWorkspace", "ws1");
  local.removeItem("akho.noActiveWorkspace");
  local.removeItem("akho.recentFolders");
  currentWorkspace = { id: "ws1", path: "/workspace", name: "workspace" };
  const host = createHostApi();
  assert.deepEqual(
    (await host.projects()).projects.map((entry) => entry.id),
    ["ws1"],
  );
  const opened = await host.openFolderPath("/home/belal/Documents");
  assert.equal(opened.id, "ws2");
  const state = await host.projects();
  assert.equal(state.activeId, "ws2");
  assert.deepEqual(
    state.projects.map((entry) => entry.displayPath),
    ["/home/belal/Documents"],
  );
  assert.equal((await host.recent())[0].path, "/home/belal/Documents");
  fetchCalls.length = 0;
  await host.closeProject("ws2");
  assert.ok(
    fetchCalls.some(
      (call) => call.path.endsWith("/api/workspaces") && call.method === "DELETE",
    ),
  );
  assert.deepEqual(await host.projects(), { activeId: null, projects: [] });
  assert.equal((await host.recent())[0].path, "/home/belal/Documents");
  await host.forgetRecent("/home/belal/Documents");
  assert.ok(
    !(await host.recent()).some(
      (entry) => entry.path === "/home/belal/Documents",
    ),
  );
  local.setItem("akho.activeWorkspace", "ws1");
  local.removeItem("akho.noActiveWorkspace");
});

test("settings migrates legacy fleet labels from live metadata, stable id hidden in provider id", async () => {
  currentWorkspace = { id: "ws1", path: "/workspace", name: "workspace" };
  local.setItem("akho.activeWorkspace", "ws1");
  local.removeItem("akho.noActiveWorkspace");
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? [
          {
            name: "fleet-a (gpu-box)",
            model: "fleet-a",
            provider: "llamarack",
            apiBase: "http://127.0.0.1:18250/v1/",
            hasKey: false,
            origin: "ssh",
            originName: "gpu-box",
            displayName: "Coder 30B",
            contextLength: 32768,
            slot: 1,
          },
          {
            name: "fleet-b",
            model: "fleet-b",
            provider: "llamarack",
            apiBase: "http://127.0.0.1:18250/v1/",
            hasKey: false,
            origin: "ssh",
            originName: "gpu-box",
            contextLength: 65536,
            slot: 2,
          },
        ]
      : undefined;
  const host = createHostApi();
  const info = await host.settings();
  assert.equal(info.providers[0].title, "Coder 30B");
  assert.equal(info.providers[1].title, "gpu-box · 64K ctx · slot 2");
  assert.deepEqual(info.providers[0].models, ["fleet-a"]);
  assert.equal(JSON.parse(info.providers[0].id).name, "fleet-a (gpu-box)");
  assert.deepEqual((info.providers[0] as any).modelInfo, {
    id: "fleet-a",
    displayName: "Coder 30B",
    device: "gpu-box",
    contextLength: 32768,
    slot: 1,
    apiBase: "http://127.0.0.1:18250/v1/",
  });
});

test("saveProvider SSH persists meaningful names for placeholder model ids", async () => {
  currentWorkspace = { id: "ws1", path: "/workspace", name: "workspace" };
  local.setItem("akho.activeWorkspace", "ws1");
  local.removeItem("akho.noActiveWorkspace");
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? []
      : msg.messageType === "config/addCustomProviderModel"
        ? { added: true, name: msg.data.name, hasKey: false }
        : undefined;
  sshConnectModels = [
    { id: "fleet-a", displayName: "Coder", contextLength: 32768, slot: 1 },
    { id: "fleet-b", displayName: "Coder", contextLength: 65536, slot: 2 },
  ];
  const host = createHostApi();
  await host.saveProvider({
    title: "gpu-box",
    ssh: { mode: "managed", host: "gpu-box", autoConnect: false },
  });
  let adds = sent.filter(
    (m) => m.messageType === "config/addCustomProviderModel",
  );
  assert.deepEqual(
    adds.map((m) => [m.data.model, m.data.name, m.data.originName]),
    [
      ["fleet-a", "Coder · gpu-box · 32K ctx", "gpu-box"],
      ["fleet-b", "Coder · gpu-box · 64K ctx", "gpu-box"],
    ],
  );
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? [
          {
            name: "fleet-a (gpu-box)",
            model: "fleet-a",
            provider: "llamarack",
            apiBase: "http://127.0.0.1:18250/v1/",
            hasKey: false,
            origin: "ssh",
            originName: "gpu-box",
          },
        ]
      : msg.messageType === "config/addCustomProviderModel" ||
          msg.messageType === "config/updateCustomProviderModel"
        ? { added: true, updated: true, name: msg.data.name, hasKey: false }
        : undefined;
  sshConnectModels = ["fleet-a", "fleet-b"];
  await host.saveProvider({
    title: "gpu-box",
    ssh: { mode: "managed", host: "gpu-box", autoConnect: false },
  });
  adds = sent.filter(
    (m) =>
      m.messageType === "config/addCustomProviderModel" ||
      m.messageType === "config/updateCustomProviderModel",
  );
  assert.deepEqual(
    adds.map((m) => [m.messageType, m.data.name, m.data.original?.name]),
    [
      [
        "config/updateCustomProviderModel",
        "gpu-box · instance 1",
        "fleet-a (gpu-box)",
      ],
      ["config/addCustomProviderModel", "gpu-box · instance 2", undefined],
    ],
  );
  sshConnectModels = ["remote-model"];
});

test("sshHosts normalizes live model metadata, models stay stable ids", async () => {
  sshStatusHosts = [
    {
      host: "gpu-box",
      connected: true,
      provider: "llamarack",
      models: [
        { id: "fleet-a", displayName: "Coder", contextLength: 32768, slot: 1 },
      ],
    },
  ];
  const host = createHostApi();
  const hosts = await host.sshHosts();
  assert.deepEqual(hosts[0].models, ["fleet-a"]);
  assert.deepEqual((hosts[0] as any).modelInfo, {
    "fleet-a": {
      id: "fleet-a",
      displayName: "Coder",
      device: "gpu-box",
      contextLength: 32768,
      slot: 1,
    },
  });
  sshStatusHosts = [{ host: "gpu-box", connected: false, models: [] }];
});

test("saveProvider migrates a legacy fleet title on next save", async () => {
  currentWorkspace = { id: "ws1", path: "/workspace", name: "workspace" };
  local.setItem("akho.activeWorkspace", "ws1");
  local.removeItem("akho.noActiveWorkspace");
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/addCustomProviderModel"
      ? { added: true, name: msg.data.name, hasKey: false }
      : undefined;
  const host = createHostApi();
  await host.saveProvider({
    provider: "llamarack",
    title: "fleet-a",
    models: ["fleet-a"],
    apiBase: "http://127.0.0.1:8888/v1",
  });
  const add = sent.find(
    (m) => m.messageType === "config/addCustomProviderModel",
  );
  assert.equal(add.data.model, "fleet-a");
  assert.equal(add.data.name, "This PC · port 8888");
});

test("settings and SSH save migrate old fleet labels to encoded live slug identity", async () => {
  currentWorkspace = { id: "ws1", path: "/workspace", name: "workspace" };
  local.setItem("akho.activeWorkspace", "ws1");
  local.removeItem("akho.noActiveWorkspace");
  const slug1 = "lfm2-5-1-2b-instruct-q4-k-m-ctx32768-p1-cuda0-r1";
  const slug2 = "lfm2-5-1-2b-instruct-q4-k-m-ctx32768-p1-cuda0-r2";
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? [
          {
            name: slug1,
            model: slug1,
            provider: "llamarack",
            apiBase: "http://127.0.0.1:18250/v1/",
            hasKey: false,
            origin: "ssh",
            originName: "gpu-box",
          },
        ]
      : undefined;
  const host = createHostApi();
  const info = await host.settings();
  assert.equal(
    info.providers[0].title,
    "LFM2.5 1.2B Instruct Q4_K_M · 32K ctx · replica 1",
  );
  assert.deepEqual(info.providers[0].models, [slug1]);
  assert.equal((info.providers[0] as any).modelInfo.replica, 1);
  assert.equal((info.providers[0] as any).modelInfo.accelerator, "CUDA 0");

  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? [
          {
            name: "fleet-a (gpu-box)",
            model: "fleet-a",
            provider: "llamarack",
            apiBase: "http://127.0.0.1:18250/v1/",
            hasKey: false,
            origin: "ssh",
            originName: "gpu-box",
          },
        ]
      : msg.messageType === "config/addCustomProviderModel" ||
          msg.messageType === "config/updateCustomProviderModel"
        ? { added: true, updated: true, name: msg.data.name, hasKey: false }
        : undefined;
  sshConnectModels = [slug1, slug2];
  await host.saveProvider({
    title: "gpu-box",
    ssh: { mode: "managed", host: "gpu-box", autoConnect: false },
  });
  const writes = sent.filter(
    (m) =>
      m.messageType === "config/addCustomProviderModel" ||
      m.messageType === "config/updateCustomProviderModel",
  );
  assert.deepEqual(
    writes.map((m) => [m.messageType, m.data.model, m.data.name, m.data.original?.model]),
    [
      [
        "config/updateCustomProviderModel",
        slug1,
        "LFM2.5 1.2B Instruct Q4_K_M · 32K ctx · replica 1",
        "fleet-a",
      ],
      [
        "config/addCustomProviderModel",
        slug2,
        "LFM2.5 1.2B Instruct Q4_K_M · 32K ctx · replica 2",
        undefined,
      ],
    ],
  );
  sshConnectModels = ["remote-model"];
});

test("settings collapses legacy Local-OpenAI loopback duplicate into one This PC LlamaRack row", async () => {
  const previousLocal = localInference;
  localInference = {
    provider: "llamarack",
    apiBase: "http://inference:8888/v1/",
    hasKey: true,
    secretName: "LOCAL_INFERENCE_API_KEY",
    secretRef: "${{ secrets.LOCAL_INFERENCE_API_KEY }}",
    models: [
      {
        id: "lfm2-5-gtx",
        displayName: "LFM2.5 1.2B Instruct Q4_K_M",
        contextLength: 4096,
        accelerator: "GTX",
      },
    ],
  };
  try {
    responder = (msg) =>
      msg.messageType === "config/listCustomProviderModels"
        ? [
            {
              name: "Local-OpenAI",
              model: "lfm2-5-gtx",
              provider: "openai",
              apiBase: "http://127.0.0.1:8888/v1",
              hasKey: false,
            },
            {
              name: "LlamaRack / llama.cpp",
              model: "AUTODETECT",
              provider: "llamarack",
              apiBase: "http://inference:8888/v1/",
              hasKey: true,
            },
            {
              name: "LM Studio",
              model: "other-model",
              provider: "openai",
              apiBase: "http://127.0.0.1:1234/v1",
              hasKey: false,
            },
          ]
        : undefined;
    const host = createHostApi();
    const info: any = await host.settings();
    assert.equal(info.providers.length, 2);
    assert.equal(info.providers[0].title, "LlamaRack / llama.cpp");
    assert.equal(info.providers[0].provider, "llamarack");
    assert.equal(info.providers[0].local, true);
    assert.deepEqual(info.providers[0].models, []);
    assert.equal(
      info.providers[0].modelInfo.displayName,
      "LFM2.5 1.2B Instruct Q4_K_M",
    );
    assert.equal(info.providers[0].modelInfo.contextLength, 4096);
    assert.equal(info.providers[1].title, "LM Studio");
    assert.equal(info.duplicateLocalProviderIds.length, 1);
    assert.equal(
      JSON.parse(info.duplicateLocalProviderIds[0]).name,
      "Local-OpenAI",
    );
    assert.ok(
      !JSON.stringify(info.providers).includes("Local-OpenAI"),
    );
  } finally {
    localInference = previousLocal;
  }
});

test("saveProvider local migrates legacy Local-OpenAI and removes duplicate beside canonical", async () => {
  const legacy = {
    name: "Local-OpenAI",
    model: "lfm2-5-gtx",
    provider: "openai",
    apiBase: "http://127.0.0.1:8888/v1",
    hasKey: false,
  };
  const canonical = {
    name: "LlamaRack / llama.cpp",
    model: "AUTODETECT",
    provider: "llamarack",
    apiBase: "http://inference:8888/v1/",
    hasKey: true,
  };
  let existing: any[] = [legacy];
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? existing
      : msg.messageType === "config/testCustomProvider"
        ? { ok: true, models: ["lfm2-5-gtx"] }
        : msg.messageType === "config/updateCustomProviderModel"
          ? { updated: true }
          : msg.messageType === "config/removeCustomProviderModel"
            ? { removed: true }
            : msg.messageType === "config/addCustomProviderModel"
              ? { added: true }
              : undefined;
  const host = createHostApi();
  sent.length = 0;
  await host.saveProvider({
    provider: "llamarack",
    title: "Local-OpenAI",
    models: [],
    apiBase: "",
  });
  assert.ok(!sent.some((m) => m.messageType === "config/addCustomProviderModel"));
  let update = sent.find(
    (m) => m.messageType === "config/updateCustomProviderModel",
  );
  assert.equal(update.data.original.name, "Local-OpenAI");
  assert.equal(update.data.name, "LlamaRack / llama.cpp");
  assert.equal(update.data.provider, "llamarack");
  assert.equal(update.data.apiBase, "http://inference:8888/v1");

  existing = [legacy, canonical];
  sent.length = 0;
  await host.saveProvider({
    provider: "llamarack",
    title: "LlamaRack / llama.cpp",
    models: [],
    apiBase: "",
  });
  assert.ok(!sent.some((m) => m.messageType === "config/addCustomProviderModel"));
  update = sent.find(
    (m) => m.messageType === "config/updateCustomProviderModel",
  );
  assert.equal(update.data.original.name, "LlamaRack / llama.cpp");
  const remove = sent.find(
    (m) => m.messageType === "config/removeCustomProviderModel",
  );
  assert.equal(remove.data.name, "Local-OpenAI");
});

test("settings presents lone legacy loopback as local and testProvider probes backend endpoint", async () => {
  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? [
          {
            name: "Local-OpenAI",
            model: "lfm2-5-gtx",
            provider: "openai",
            apiBase: "http://127.0.0.1:8888/v1",
            hasKey: false,
          },
        ]
      : msg.messageType === "config/testCustomProvider"
        ? { ok: true, models: ["lfm2-5-gtx"] }
        : undefined;
  const host = createHostApi();
  const info: any = await host.settings();
  assert.equal(info.providers.length, 1);
  assert.equal(info.providers[0].title, "LlamaRack / llama.cpp");
  assert.equal(info.providers[0].provider, "llamarack");
  assert.equal(info.providers[0].local, true);
  assert.deepEqual(info.providers[0].models, ["lfm2-5-gtx"]);
  const result = await host.testProvider(info.providers[0].id);
  assert.equal(result.ok, true);
  const probe = sent.find((m) => m.messageType === "config/testCustomProvider");
  assert.equal(probe.data.apiBase, "http://inference:8888/v1");
  assert.equal(probe.data.provider, "llamarack");
  assert.equal(probe.data.secretRef, "${{ secrets.LOCAL_INFERENCE_API_KEY }}");
});

test("saveProvider SSH probes empty connect models, migrates replicas across tunnel port, removes stale", async () => {
  const slug1 = "lfm2-5-1-2b-instruct-q4-k-m-ctx32768-p1-cuda0-r1";
  const slug2 = "lfm2-5-1-2b-instruct-q4-k-m-ctx32768-p1-cuda0-r2";
  sent.length = 0;
  sshConnectModels = [];
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? [
          {
            name: "fleet-a (gpu-box)",
            model: "fleet-a",
            provider: "llamarack",
            apiBase: "http://127.0.0.1:19000/v1/",
            hasKey: false,
            origin: "ssh",
            originName: "gpu-box",
          },
          {
            name: "old-model (gpu-box)",
            model: "old-model",
            provider: "llamarack",
            apiBase: "http://127.0.0.1:19000/v1/",
            hasKey: false,
            origin: "ssh",
            originName: "gpu-box",
          },
        ]
      : msg.messageType === "config/testCustomProvider"
        ? { ok: true, models: [slug1, slug2] }
        : msg.messageType === "config/updateCustomProviderModel" ||
            msg.messageType === "config/addCustomProviderModel" ||
            msg.messageType === "config/removeCustomProviderModel"
          ? { added: true, updated: true, removed: true }
          : undefined;
  const host = createHostApi();
  const result = await host.saveProvider({
    title: "gpu-box",
    ssh: { mode: "managed", host: "gpu-box", autoConnect: false },
  });
  assert.ok(result.warning);
  assert.match(result.warning, /SSH tunnel connected, 2 models/);
  const probe = sent.find((m) => m.messageType === "config/testCustomProvider");
  assert.equal(probe.data.apiBase, "http://127.0.0.1:18250/v1/");
  assert.equal(probe.data.provider, "llamarack");
  const writes = sent.filter(
    (m) =>
      m.messageType === "config/updateCustomProviderModel" ||
      m.messageType === "config/addCustomProviderModel",
  );
  assert.deepEqual(
    writes.map((m) => [m.data.model, m.data.name, m.data.apiBase]),
    [
      [slug1, "LFM2.5 1.2B Instruct Q4_K_M · 32K ctx · replica 1", "http://127.0.0.1:18250/v1/"],
      [slug2, "LFM2.5 1.2B Instruct Q4_K_M · 32K ctx · replica 2", "http://127.0.0.1:18250/v1/"],
    ],
  );
  const remove = sent.find(
    (m) => m.messageType === "config/removeCustomProviderModel",
  );
  assert.equal(remove.data.model, "old-model");
  assert.ok(!JSON.stringify(writes.map((m) => m.data.name)).includes("fleet-"));

  sent.length = 0;
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? []
      : msg.messageType === "config/testCustomProvider"
        ? { ok: true, models: [] }
        : undefined;
  const empty = await host.saveProvider({
    title: "gpu-box",
    ssh: { mode: "managed", host: "gpu-box", autoConnect: false },
  });
  assert.ok(empty.warning);
  assert.match(empty.warning, /no models/i);
  assert.ok(!empty.warning.startsWith("SSH tunnel connected"));
  sshConnectModels = ["remote-model"];
});

test("ssh bridge installs eagerly and Connect posts backend connect without a status prefetch", async () => {
  const slug1 = "lfm2-5-1-2b-instruct-q4-k-m-ctx32768-p1-cuda0-r1";
  const slug2 = "lfm2-5-1-2b-instruct-q4-k-m-ctx32768-p1-cuda0-r2";
  sshConnectModels = [slug1, slug2];
  sshStatusHosts = [
    {
      host: "gpu-box",
      connected: true,
      models: [slug1, slug2],
      provider: "llamarack",
      remotePort: 8888,
    },
  ];
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? []
      : msg.messageType === "config/addCustomProviderModel"
        ? { added: true }
        : undefined;
  delete fakeFrame.contentWindow.desktopSshMachines;
  fetchCalls.length = 0;
  createHostApi();
  const bridge = fakeFrame.contentWindow.desktopSshMachines;
  assert.ok(bridge, "bridge absent before loadWorkspaces");
  const rows = await bridge.setConnected("gpu-box", true);
  assert.equal(fetchCalls[0].method, "POST");
  assert.ok(fetchCalls[0].path.endsWith("/api/ssh/connect"), fetchCalls[0].path);
  assert.equal(JSON.parse(fetchCalls[0].body).save, true);
  assert.equal(rows[0].connected, true);
  assert.match(rows[0].models.join(" "), /replica 1/);
  assert.match(rows[0].models.join(" "), /replica 2/);
  assert.ok(!JSON.stringify(rows).includes("fleet-"));
  sshConnectModels = ["remote-model"];
});

test("ssh bridge reinstalls on frame load and answers postMessage list and errors", async () => {
  sshStatusHosts = [{ host: "gpu-box", connected: false, models: [] }];
  createHostApi();
  fakeFrame.contentWindow = {
    postMessage: (message: any) => frameMessages.push(message),
  };
  for (const handler of fakeFrame.listeners.load ?? []) handler();
  assert.ok(
    fakeFrame.contentWindow.desktopSshMachines,
    "bridge absent after frame load",
  );
  frameMessages.length = 0;
  for (const handler of windowListeners.message ?? [])
    handler({
      origin: "http://127.0.0.1:3001",
      source: fakeFrame.contentWindow,
      data: { type: "akho/sshMachines", action: "list", requestId: "r1" },
    });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const reply = frameMessages.find(
    (message) =>
      message.type === "akho/sshMachinesResult" && message.requestId === "r1",
  );
  assert.ok(reply, "no postMessage reply");
  assert.equal(reply.ok, true);
  assert.equal(reply.rows[0].id, "gpu-box");
  assert.equal(reply.rows[0].connected, false);
});

test("ssh bridge Connect rejects when status still disconnected or backend reports offline", async () => {
  sshConnectModels = ["remote-model"];
  sshStatusHosts = [{ host: "gpu-box", connected: false, models: [] }];
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? []
      : msg.messageType === "config/addCustomProviderModel"
        ? { added: true }
        : undefined;
  createHostApi();
  const bridge = fakeFrame.contentWindow.desktopSshMachines;
  assert.ok(bridge, "bridge absent");
  await assert.rejects(
    bridge.setConnected("gpu-box", true),
    /still disconnected|did not connect/i,
  );
  sshConnectReply = {
    body: {
      ok: false,
      connected: false,
      state: "offline",
      error: "gpu-box appears offline",
      models: [],
    },
  };
  try {
    await assert.rejects(bridge.setConnected("gpu-box", true), /offline/);
  } finally {
    sshConnectReply = null;
  }
});
