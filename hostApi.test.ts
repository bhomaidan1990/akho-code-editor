import assert from "node:assert/strict";
import test from "node:test";

const sent: any[] = [];
const replaced: string[] = [];
let responder: (msg: any) => unknown = () => undefined;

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
    prompt: () => null,
    parent: { postMessage: () => {} },
    addEventListener: () => {},
  },
  document: {
    getElementById: () => null,
    body: { classList: { toggle() {} } },
  },
  fetch: async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      workspaces: [{ id: "ws1", path: "/workspace", name: "workspace" }],
    }),
  }),
});

const { createHostApi } = await import("./hostApi.ts");

test("token in URL is stripped and never persisted", () => {
  createHostApi();
  assert.equal(local.map.has("akho.token"), false);
  assert.equal(session.map.has("akho.token"), false);
  assert.ok(replaced.some((u) => !u.includes("url-token")));
});

test("settings maps backend custom provider models", async () => {
  responder = (msg) =>
    msg.messageType === "config/listCustomProviderModels"
      ? [
          {
            name: "Local",
            model: "m1",
            apiBase: "http://127.0.0.1:11434/v1",
            hasKey: false,
          },
        ]
      : undefined;
  const host = createHostApi();
  const info = await host.settings();
  assert.equal(info.providers.length, 1);
  assert.equal(info.providers[0].title, "Local");
  assert.deepEqual(info.providers[0].models, ["m1"]);
  assert.equal(info.providers[0].apiBase, "http://127.0.0.1:11434/v1");
  assert.ok(info.ollamaUrl.startsWith("http"));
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

test("saveProvider refuses plaintext key without sending it", async () => {
  sent.length = 0;
  const host = createHostApi();
  await assert.rejects(
    host.saveProvider({
      provider: "openai",
      title: "X",
      models: ["m"],
      apiBase: "https://api.example.com/v1",
      apiKey: "sk-secret",
    }),
    /secret store|plaintext/i,
  );
  assert.equal(JSON.stringify(sent).includes("sk-secret"), false);
});

test("saveProvider without key adds custom provider model", async () => {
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
});

test("unbacked panels fail honestly, never fake success", async () => {
  const host = createHostApi();
  await assert.rejects(host.git({ action: "state" }), /git.*no endpoint/i);
  await assert.rejects(
    host.shellRunArgv({ argv: ["ls"] }),
    /shell.*no endpoint/i,
  );
  await assert.rejects(
    host.shellRunRawShell({ command: "ls" }),
    /shell.*no endpoint/i,
  );
  await assert.rejects(host.renameFile("a", "b"), /rename.*no endpoint/i);
  await assert.rejects(host.deleteFile("a"), /delete.*no endpoint/i);
  await assert.rejects(host.readImage("a.png"), /image.*no endpoint/i);
  await assert.rejects(host.readPdf("a.pdf"), /pdf.*no endpoint/i);
  await assert.rejects(host.setSshConnected("x", true), /ssh.*no endpoint/i);
  await assert.rejects(
    host.saveProvider({
      provider: "ollama",
      title: "SSH",
      models: [],
      ssh: { mode: "existing", localPort: 11435 },
    }),
    /ssh.*no endpoint/i,
  );
});
