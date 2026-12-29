import assert from "node:assert/strict";
import test from "node:test";

const sent: any[] = [];
const fetchCalls: any[] = [];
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
  fetch: async (url: string, init: any = {}) => {
    const path = String(url);
    fetchCalls.push({ path, method: init.method ?? "GET", body: init.body });
    const reply = (status: number, body: unknown) => ({
      ok: status < 300,
      status,
      json: async () => body,
    });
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
      });
    }
    if (path.endsWith("/api/ssh/status")) {
      return reply(200, {
        capability: false,
        state: "disconnected",
        detail: "host-side",
      });
    }
    if (path.endsWith("/api/ssh/connect")) {
      return reply(501, {
        ok: false,
        error: "SSH tunnels stay host-side",
        capability: "ssh.connect",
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
    return reply(200, {
      workspaces: [{ id: "ws1", path: "/workspace", name: "workspace" }],
    });
  },
});

const { ansiToHtml, createHostApi, stripAnsi } = await import("./hostApi.ts");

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
  const before = fetchCalls.filter((c) => c.path.endsWith("/git")).length;
  const pushed = await host.git({ action: "push" });
  assert.equal(pushed.ok, false);
  assert.match(pushed.message ?? "", /git push deferred \(501\)/);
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

test("ssh connect is deferred 501, disconnect is a no-op status check", async () => {
  const host = createHostApi();
  await assert.rejects(
    host.setSshConnected("x", true),
    /ssh\.connect deferred \(501\).*host-side/,
  );
  await host.setSshConnected("x", false);
  await assert.rejects(
    host.saveProvider({
      provider: "ollama",
      title: "SSH",
      models: [],
      ssh: { mode: "existing", localPort: 11435 },
    }),
    /ssh provider.*host-side/i,
  );
});

test("ansiToHtml renders colors and escapes html, stripAnsi cleans copy text", () => {
  const raw = "\u001b[31mERROR\u001b[0m <b>plain</b> \u001b[1m\u001b[36mINFO\u001b[0m";
  const html = ansiToHtml(raw);
  assert.match(html, /color:#e5534b[^>]*>ERROR<\/span>/);
  assert.match(html, /&lt;b&gt;plain&lt;\/b&gt;/);
  assert.match(html, /font-weight:bold[^>]*>INFO<\/span>/);
  assert.equal(stripAnsi(raw), "ERROR <b>plain</b> INFO");
});

test("ansiToHtml resets fg and bold, renders bg 256 and truecolor, strips osc", () => {
  assert.equal(ansiToHtml("\u001b[31mred\u001b[39mdefault"), '<span style="color:#e5534b;">red</span>default');
  assert.equal(ansiToHtml("\u001b[1mbold\u001b[22mnormal"), '<span style="font-weight:bold">bold</span>normal');
  assert.match(ansiToHtml("\u001b[41mbg\u001b[0mplain"), /background:#e5534b[^>]*>bg<\/span>plain/);
  assert.match(ansiToHtml("\u001b[38;5;196m256\u001b[0mplain"), /color:rgb\(255,0,0\)[^>]*>256<\/span>plain/);
  assert.match(ansiToHtml("\u001b[38;2;10;20;30mtc\u001b[0mplain"), /color:rgb\(10,20,30\)[^>]*>tc<\/span>plain/);
  assert.equal(ansiToHtml("\u001b]8;;http://x\u0007link\u001b]8;;\u0007"), "link");
  assert.equal(stripAnsi("\u001b]8;;http://x\u0007link\u001b]8;;\u0007"), "link");
});
