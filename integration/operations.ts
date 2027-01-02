import { unavailable } from "./apiClient.ts";
import type { HostContext } from "./context.ts";
import type { HostApi } from "./types.ts";

export function createOperationsModule(
  ctx: HostContext,
): Pick<
  HostApi,
  | "readLogs"
  | "toolsStatus"
  | "copyLogs"
  | "saveLogs"
  | "listPlaintextSecrets"
  | "migratePlaintextSecret"
  | "git"
  | "shellRunArgv"
  | "shellRunRawShell"
  | "shellCancel"
  | "terminalCreate"
  | "terminalInput"
  | "terminalOutput"
  | "terminalResize"
  | "terminalKill"
  | "onShellStarted"
  | "onProjects"
  | "onContextRequest"
  | "onCommand"
  | "onOpenFile"
  | "onInsertText"
  | "onApplyState"
  | "onModelState"
  | "onPlanState"
  | "popupMenu"
> {
  return {
  async readLogs() {
    const body = await ctx.api("/api/logs").catch(() => null);
    return body?.logs || "No backend log entries yet.";
  },
  async toolsStatus() {
    return ctx.api("/api/tools-status");
  },
  async copyLogs() {
    await navigator.clipboard?.writeText(await ctx.host().readLogs());
    return { ok: true };
  },
  async saveLogs() {
    const text = await ctx.host().readLogs();
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "akho-logs.txt";
    link.click();
    URL.revokeObjectURL(url);
    return { ok: true, path: "akho-logs.txt" };
  },
  async listPlaintextSecrets() {
    return [];
  },
  async migratePlaintextSecret() {
    return unavailable(
      "secret migration",
      "no secret store route in akho-backend",
    );
  },
  async git(request) {
    const caps = await ctx.workspace.capabilities();
    if (caps?.git?.deferred?.includes(request.action)) {
      return {
        ok: false,
        message: `git ${request.action} deferred (501): ${caps.git.reason}`,
      };
    }
    try {
      return await ctx.api(`/api/workspaces/${await ctx.workspace.workspaceId()}/git`, {
        method: "POST",
        body: JSON.stringify(request),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("deferred (501)")) {
        return { ok: false, message };
      }
      throw error;
    }
  },
  async shellRunArgv(request) {
    const id = await ctx.workspace.workspaceId();
    const started = await ctx.api(`/api/workspaces/${id}/shell/argv`, {
      method: "POST",
      body: JSON.stringify(request),
    });
    const runId = String(started.runId ?? "");
    ctx.handlers.shellStarted.forEach((h) => h({ runId, kind: "argv" }));
    for (;;) {
      const poll = await ctx.api(
        `/api/workspaces/${id}/shell/${encodeURIComponent(runId)}`,
      );
      if (poll.done) {
        return poll.ok
          ? { runId, kind: "argv", ...poll.outcome }
          : { runId, kind: "argv", error: poll.error ?? "shell run failed" };
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  },
  async shellRunRawShell(request) {
    const caps = await ctx.workspace.capabilities();
    if (caps && caps.shell?.rawShell === false) {
      throw new Error(
        `shell.raw deferred (501): ${caps.shell.reason} Nothing was run.`,
      );
    }
    await ctx.api(`/api/workspaces/${await ctx.workspace.workspaceId()}/shell/raw`, {
      method: "POST",
      body: JSON.stringify(request),
    });
    throw new Error("shell.raw: backend accepted raw shell unexpectedly");
  },
  async terminalCreate(cols, rows) {
    let id: string;
    try {
      id = await ctx.workspace.workspaceId();
    } catch {
      id = (await ctx.workspace.replaceFolder("")).id;
    }
    return ctx.api(`/api/workspaces/${id}/terminal`, {
      method: "POST",
      body: JSON.stringify({ cols, rows }),
    });
  },
  async terminalInput(id, data) {
    await ctx.api(`/api/workspaces/${await ctx.workspace.workspaceId()}/terminal/${id}/input`, {
      method: "POST",
      body: JSON.stringify({ data }),
    });
  },
  async terminalOutput(id, offset) {
    return ctx.api(
      `/api/workspaces/${await ctx.workspace.workspaceId()}/terminal/${id}/output?offset=${offset}`,
    );
  },
  async terminalResize(id, cols, rows) {
    await ctx.api(
      `/api/workspaces/${await ctx.workspace.workspaceId()}/terminal/${id}/resize`,
      {
        method: "POST",
        body: JSON.stringify({ cols, rows }),
      },
    );
  },
  async terminalKill(id) {
    await ctx.api(`/api/workspaces/${await ctx.workspace.workspaceId()}/terminal/${id}/kill`, {
      method: "POST",
      body: "{}",
    }).catch(() => undefined);
  },
  async shellCancel(runId) {
    const body = await ctx.api(
      `/api/workspaces/${await ctx.workspace.workspaceId()}/shell/cancel`,
      { method: "POST", body: JSON.stringify({ runId }) },
    ).catch(() => null);
    return Boolean(body?.cancelled);
  },
  onShellStarted(handler) {
    ctx.handlers.shellStarted.push(handler);
  },
  onProjects(handler) {
    ctx.handlers.projects.push(handler);
  },
  onContextRequest(handler) {
    ctx.handlers.context.push(handler);
  },
  onCommand(handler) {
    ctx.handlers.command.push(handler);
    window.addEventListener("message", (event) => {
      if (event.origin !== location.origin) return;
      if (event.data?.type === "akho/command") handler(event.data.command);
      if (event.data?.type === "akho/openFile") {
        ctx.handlers.openFile.forEach((h) => h(event.data.file));
      }
      if (event.data?.type === "akho/insertText") {
        ctx.handlers.insertText.forEach((h) => h(event.data.text));
      }
    });
  },
  onOpenFile(handler) {
    ctx.handlers.openFile.push(handler);
  },
  onInsertText(handler) {
    ctx.handlers.insertText.push(handler);
  },
  onApplyState(handler) {
    ctx.handlers.applyState.push(handler);
  },
  onModelState(handler) {
    ctx.handlers.modelState.push(handler);
    window.addEventListener("message", (event) => {
      if (event.origin !== location.origin) return;
      let msg: any;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const type = String(msg.messageType).replace(/^host\//, "desktop/");
      if (type === "desktop/modelState") handler(msg.data);
      if (type === "desktop/planState")
        ctx.handlers.planState.forEach((h) => h(msg.data));
    });
  },
  onPlanState(handler) {
    ctx.handlers.planState.push(handler);
  },
  popupMenu() {},
  };
}
