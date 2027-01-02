import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  sshApprovalNotice,
  sshStatusDetail,
  sshToggleLabel,
  toggleSshMachine,
} from "./sshStatus.ts";

test("failed SSH auth shows the message and returns the Connect button", () => {
  const status = {
    state: "failed" as const,
    detail:
      "SSH authentication required for GPU box. Approve the Tailscale authentication/check request, then click Connect again.",
  };
  assert.match(sshStatusDetail(status), /authentication required/);
  assert.equal(sshToggleLabel(status), "Connect");
  assert.equal(
    sshToggleLabel({ state: "connecting", detail: "Connecting..." }),
    "Disconnect",
  );
});

test("auth approval notice carries validated Approve action, dedupes per machine", () => {
  const status = {
    state: "connecting" as const,
    detail: "Waiting for Tailscale authentication approval for GPU box.",
    authRequired: true,
    approvalUrl: "https://login.tailscale.com/a/abc123",
  };
  const notice = sshApprovalNotice("gpu-1", "GPU box", status);
  assert.equal(notice?.dedupeKey, "ssh-approval:gpu-1");
  assert.match(notice?.title ?? "", /GPU box/);
  assert.deepEqual(notice?.actions, [
    {
      id: "ssh-approve:gpu-1",
      label: "Approve",
      style: "primary",
      href: "https://login.tailscale.com/a/abc123",
    },
  ]);
  assert.equal(
    sshApprovalNotice("gpu-1", "GPU box", status)?.dedupeKey,
    notice?.dedupeKey,
  );
});

test("invalid approval URL falls back to text-only notice, resolved clears", () => {
  const bad = sshApprovalNotice("gpu-1", "GPU box", {
    state: "failed",
    detail: "SSH authentication required for GPU box. Click Connect again.",
    authRequired: true,
    approvalUrl: "https://example.invalid/a/abc123",
  });
  assert.equal(bad?.actions, undefined);
  assert.doesNotMatch(bad?.message ?? "", /example\.invalid/);
  assert.equal(
    sshApprovalNotice("gpu-1", "GPU box", {
      state: "connected",
      detail: "Connected",
    }),
    null,
  );
  assert.equal(
    sshToggleLabel({ state: "failed", detail: "timed out" }),
    "Connect",
  );
});

test("Settings Connect posts connect and save without machine metadata, verifies truthful replicas", async () => {
  const calls: any[] = [];
  const slug1 = "lfm2-5-1-2b-instruct-q4-k-m-ctx32768-p1-cuda0-r1";
  const slug2 = "lfm2-5-1-2b-instruct-q4-k-m-ctx32768-p1-cuda0-r2";
  const desktop = {
    async connectSsh(host: string, disconnect: boolean, machine: any) {
      calls.push(["connect", host, disconnect, machine]);
      return {
        host,
        connected: true,
        models: [slug1, slug2],
        provider: "llamarack",
        remotePort: 8888,
        inferenceUrl: "http://127.0.0.1:41001/v1",
      };
    },
    async saveProvider(input: any) {
      calls.push(["save", input]);
      return {
        hasKey: false,
        persisted: true,
        warning: "SSH tunnel connected, 2 models discovered live from gpu-box.",
      };
    },
    async sshHosts() {
      calls.push(["status"]);
      return [
        { host: "gpu-box", connected: true, models: [slug1, slug2, "fleet-a"] },
      ];
    },
  };
  const result = await toggleSshMachine(desktop as any, {
    host: "gpu-box",
    label: "gpu-box",
    connected: false,
  });
  assert.deepEqual(
    calls.map((c) => c[0]),
    ["connect", "save", "status"],
  );
  assert.equal(calls[0][1], "gpu-box");
  assert.equal(calls[0][2], false);
  assert.equal(calls[1][1].ssh.host, "gpu-box");
  assert.equal(calls[1][1].ssh.provider, "llamarack");
  assert.equal(calls[1][1].ssh.remotePort, 8888);
  assert.equal(result.connected, true);
  assert.deepEqual(result.models, [slug1, slug2]);
});

test("Settings Connect timeout and offline errors surface, save is not called", async () => {
  let saves = 0;
  const base = {
    async saveProvider() {
      saves += 1;
      return { hasKey: false, persisted: true };
    },
    async sshHosts() {
      return [];
    },
  };
  await assert.rejects(
    toggleSshMachine(
      {
        ...base,
        async connectSsh() {
          throw new Error("SSH connect timed out after 120s");
        },
      } as any,
      { host: "gpu-box", label: "gpu-box", connected: false },
    ),
    /timed out/,
  );
  await assert.rejects(
    toggleSshMachine(
      {
        ...base,
        async connectSsh() {
          return {
            host: "gpu-box",
            connected: false,
            models: [],
            state: "offline",
            error: "gpu-box appears offline",
          };
        },
      } as any,
      { host: "gpu-box", label: "gpu-box", connected: false },
    ),
    /offline/,
  );
  await assert.rejects(
    toggleSshMachine(
      {
        ...base,
        async connectSsh() {
          return { host: "gpu-box", connected: true, models: [] };
        },
      } as any,
      { host: "gpu-box", label: "gpu-box", connected: false },
    ),
    /no model server endpoint/,
  );
  assert.equal(saves, 0);
});

test("Settings Connect rejects when post-connect status still disconnected or model-free", async () => {
  const desktop = (hosts: any[]) => ({
    async connectSsh(host: string) {
      return {
        host,
        connected: true,
        models: ["remote-model"],
        inferenceUrl: "http://127.0.0.1:41001/v1",
      };
    },
    async saveProvider() {
      return {
        hasKey: false,
        persisted: true,
        warning: "SSH tunnel connected, 1 models discovered live from gpu-box.",
      };
    },
    async sshHosts() {
      return hosts;
    },
  });
  await assert.rejects(
    toggleSshMachine(
      desktop([{ host: "gpu-box", connected: false, models: [] }]) as any,
      {
        host: "gpu-box",
        label: "gpu-box",
        connected: false,
      },
    ),
    /still disconnected/,
  );
  await assert.rejects(
    toggleSshMachine(
      desktop([
        { host: "gpu-box", connected: true, models: ["fleet-b"] },
      ]) as any,
      {
        host: "gpu-box",
        label: "gpu-box",
        connected: false,
      },
    ),
    /no models/,
  );
});

test("Settings Disconnect posts disconnect and verifies status", async () => {
  const calls: any[] = [];
  const result = await toggleSshMachine(
    {
      async connectSsh(host: string, disconnect: boolean) {
        calls.push([host, disconnect]);
        return { host, connected: false, models: [] };
      },
      async saveProvider() {
        throw new Error("save must not run on disconnect");
      },
      async sshHosts() {
        return [{ host: "gpu-box", connected: false, models: [] }];
      },
    } as any,
    { host: "gpu-box", label: "gpu-box", connected: true },
  );
  assert.deepEqual(calls, [["gpu-box", true]]);
  assert.equal(result.connected, false);
});

test("workbench Settings device card Connect has no silent machine gate", () => {
  const workbench = readFileSync(
    new URL("../settings/settingsPanel.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(workbench, /if \(machine\) \{\s*toggle\.textContent/);
  assert.match(
    workbench,
    /toggleSshMachine\(deps\.desktop, \{\s*host: machine\?\.host \?\? device/,
  );
  assert.match(
    workbench,
    /toggle\.textContent = connected \? "Disconnecting" : "Connecting";\s*const result = await toggleSshMachine/,
  );
});
