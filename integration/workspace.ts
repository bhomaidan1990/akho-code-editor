import type { HostContext, WorkspaceModule } from "./context.ts";
import { normalizeModels, v1Base } from "./providers.ts";
import type {
  LocalInferenceInfo,
  ProjectInfo,
  ProjectState,
} from "./types.ts";

export function createWorkspaceModule(ctx: HostContext): WorkspaceModule {
  const session = ctx.session;
  function state(): ProjectState {
    const active = session.workspaces.find((w) => w.id === session.activeId);
    return { activeId: session.activeId, projects: active ? [active] : [] };
  }

  function rememberRecent(entry: ProjectInfo) {
    const path = entry.displayPath ?? entry.hostPath ?? entry.path;
    session.recentFolders = [
      { path, name: entry.name },
      ...session.recentFolders.filter((recent) => recent.path !== path),
    ].slice(0, 12);
    localStorage.setItem("akho.recentFolders", JSON.stringify(session.recentFolders));
  }

  function reloadChatFrame(id: string | null) {
    const frame = document.getElementById(
      "chat-frame",
    ) as HTMLIFrameElement | null;
    if (!frame) return;
    frame.src = id
      ? `/chat/?workspace=${encodeURIComponent(id)}&reload=${Date.now()}`
      : "about:blank";
    ctx.ssh.installSshBridge();
  }

  function notifyProjects() {
    const current = state();
    for (const handler of ctx.handlers.projects) handler(current);
  }
  function persistWorkspaceSelection() {
    localStorage.removeItem("akho.closedWorkspaces");
    localStorage.removeItem("akho.forgotten");
    if (session.activeId) {
      localStorage.setItem("akho.activeWorkspace", session.activeId);
      localStorage.removeItem("akho.noActiveWorkspace");
    } else {
      localStorage.removeItem("akho.activeWorkspace");
      localStorage.setItem("akho.noActiveWorkspace", "1");
    }
  }

  async function loadWorkspaces(): Promise<ProjectState> {
    const body = await ctx.api("/api/workspaces");
    const listed: ProjectInfo[] = body.workspaces ?? [];
    const current =
      listed.find((entry) => entry.id === session.activeId) ??
      listed[listed.length - 1];
    session.workspaces = current ? [current] : [];
    session.activeId = session.noActiveWorkspace ? null : (current?.id ?? null);
    session.noActiveWorkspace = !session.activeId;
    persistWorkspaceSelection();
    if (current && session.activeId) rememberRecent(current);
    if (!session.chatFrameReloaded) {
      session.chatFrameReloaded = true;
      reloadChatFrame(session.activeId);
    }
    ctx.socket.connect();
    ctx.ssh.installSshBridge();
    return state();
  }

  async function replaceFolder(path: string): Promise<ProjectInfo> {
    const body = await ctx.api("/api/workspaces", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
    const entry = body.workspace as ProjectInfo;
    session.workspaces = [entry];
    rememberRecent(entry);
    await ctx.host().activate(entry.id);
    return entry;
  }
  function activeWorkspace(): ProjectInfo {
    const found = session.workspaces.find((w) => w.id === session.activeId);
    if (!found) throw new Error("no workspace selected");
    return found;
  }

  function filePath(path: string): string {
    const workspace = activeWorkspace();
    const plain = path.startsWith("file://")
      ? decodeURIComponent(new URL(path).pathname)
      : path;
    return plain.startsWith(workspace.path + "/")
      ? plain.slice(workspace.path.length + 1)
      : plain.replace(/^\.\//, "");
  }

  function capabilities(refresh = false): Promise<any> {
    if (refresh) session.capsPromise = undefined;
    session.capsPromise ??= ctx.api("/api/capabilities", {}, false, 10000).catch(
      () => null,
    );
    return session.capsPromise;
  }

  async function localInference(
    refresh = false,
  ): Promise<LocalInferenceInfo | undefined> {
    const caps = await capabilities(refresh);
    const raw =
      caps?.localInference ?? caps?.inference?.local ?? caps?.localProvider;
    const endpoint =
      raw?.apiBase ?? raw?.inferenceUrl ?? raw?.url ?? raw?.endpoint;
    if (!raw || !endpoint || !URL.canParse(String(endpoint))) return undefined;
    return {
      provider: String(raw.provider ?? raw.kind ?? "llamarack").toLowerCase(),
      apiBase: v1Base(String(endpoint)),
      hasKey: Boolean(raw.hasKey ?? raw.secretRef ?? raw.secretName),
      secretName: raw.secretName ? String(raw.secretName) : undefined,
      secretRef: raw.secretRef ? String(raw.secretRef) : undefined,
      ...(Array.isArray(raw.models)
        ? (() => {
            const normalized = normalizeModels(raw.models, {
              device: "This PC",
            });
            return {
              models: normalized.models,
              ...(normalized.modelInfo
                ? { modelInfo: normalized.modelInfo }
                : {}),
            };
          })()
        : {}),
    };
  }

  async function workspaceId(): Promise<string> {
    if (!session.activeId || !session.workspaces.length)
      await loadWorkspaces().catch(() => undefined);
    if (!session.activeId) throw new Error("no workspace selected");
    return session.activeId;
  }
  return {
    api: {
    async info() {
      await loadWorkspaces();
      const workspace = activeWorkspace();
      return {
        path: workspace.displayPath ?? workspace.hostPath ?? workspace.path,
        name: workspace.name,
        branch: "",
      };
    },
    projects: loadWorkspaces,
    async activate(id) {
      if (id && !session.workspaces.some((entry) => entry.id === id)) {
        await loadWorkspaces();
      }
      if (id && !session.workspaces.some((entry) => entry.id === id)) return;
      const changed = session.activeId !== id;
      session.activeId = id;
      session.noActiveWorkspace = !id;
      persistWorkspaceSelection();
      if (id) {
        ctx.socket.connect();
        if (changed) reloadChatFrame(id);
      }
      notifyProjects();
    },
    async closeProject(id) {
      if (session.activeId !== id && !session.workspaces.some((entry) => entry.id === id)) {
        return;
      }
      await ctx.api("/api/workspaces", { method: "DELETE" });
      session.workspaces = [];
      session.activeId = null;
      session.noActiveWorkspace = true;
      persistWorkspaceSelection();
      ctx.socket.close();
      reloadChatFrame(null);
      notifyProjects();
    },
    async browseFolders(path = "") {
      return ctx.api(`/api/folders?path=${encodeURIComponent(path)}`);
    },
    openFolderPath: replaceFolder,
    async openFolder() {
      const path = window.prompt(
        "Absolute folder path on the host, for example /home/you/project",
      );
      if (!path) return;
      await ctx.host().openFolderPath(path.trim());
    },
    openRecent: replaceFolder,
    async recent() {
      return session.recentFolders.map((entry) => ({ ...entry, exists: true }));
    },
    async forgetRecent(path) {
      session.recentFolders = session.recentFolders.filter((entry) => entry.path !== path);
      localStorage.setItem(
        "akho.recentFolders",
        JSON.stringify(session.recentFolders),
      );
    },    },
    loadWorkspaces,
    replaceFolder,
    workspaceId,
    filePath,
    capabilities,
    localInference,
  };
}
