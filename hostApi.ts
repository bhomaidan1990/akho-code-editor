import { configValue, createApiClient } from "./integration/apiClient.ts";
import { createChatBridgeModule } from "./integration/chatBridge.ts";
import type { HostContext } from "./integration/context.ts";
import { createFilesModule } from "./integration/files.ts";
import { createOperationsModule } from "./integration/operations.ts";
import { createProvidersModule } from "./integration/providers.ts";
import { createSshModule } from "./integration/ssh.ts";
import type {
  ApplyState,
  Handler,
  HostApi,
  ModelState,
  PlanPanelState,
  ProjectInfo,
  ProjectState,
  WorkbenchContext,
  WorkbenchQuery,
} from "./integration/types.ts";
import { createSocketChannel } from "./integration/websocket.ts";
import { createWorkspaceModule } from "./integration/workspace.ts";

export type {
  ApplyState,
  ChatModel,
  ChatModels,
  Entry,
  GitFileChange,
  GitRequest,
  GitResult,
  GitState,
  HostApi,
  ModelIdentity,
  ModelState,
  OllamaParallelResult,
  OllamaParallelSettings,
  PlaintextSecretInfo,
  PlanPanelState,
  Position,
  Problem,
  ProjectInfo,
  ProjectState,
  ProviderInfo,
  Range,
  ReviewState,
  ShellOutcome,
  SshConnection,
  SshHostInfo,
  SshStatus,
  WorkspaceSearchResult,
} from "./integration/types.ts";

export function createHostApi(): HostApi {
  const backendUrl = configValue("backend").replace(/\/$/, "");
  localStorage.removeItem("akho.token");
  sessionStorage.removeItem("akho.token");
  if (new URLSearchParams(location.search).has("token")) {
    const params = new URLSearchParams(location.search);
    params.delete("token");
    const query = params.toString();
    history.replaceState(
      null,
      "",
      location.pathname + (query ? `?${query}` : ""),
    );
  }
  const noActiveWorkspace =
    localStorage.getItem("akho.noActiveWorkspace") === "1";
  let recentFolders: { path: string; name: string }[] = [];
  try {
    const saved = JSON.parse(
      localStorage.getItem("akho.recentFolders") ?? "[]",
    );
    if (Array.isArray(saved)) {
      recentFolders = saved.filter(
        (entry) =>
          typeof entry?.path === "string" && typeof entry?.name === "string",
      );
    }
  } catch {}
  const handlers = {
    filesChanged: [] as Handler<string>[],
    projects: [] as Handler<ProjectState>[],
    context: [] as ((id: string, q: WorkbenchQuery) => WorkbenchContext)[],
    command: [] as Handler<string>[],
    openFile: [] as Handler<{ filepath: string; txId?: string }>[],
    insertText: [] as Handler<string>[],
    applyState: [] as Handler<ApplyState>[],
    modelState: [] as Handler<ModelState>[],
    planState: [] as Handler<PlanPanelState>[],
    shellStarted: [] as Handler<{ runId: string; kind: string }>[],
    sshStatus: [] as (() => void)[],
  };
  const ctx = {
    backendUrl,
    session: {
      workspaces: [] as ProjectInfo[],
      activeId: noActiveWorkspace
        ? null
        : localStorage.getItem("akho.activeWorkspace"),
      noActiveWorkspace,
      recentFolders,
      chatFrameReloaded: false,
      capsPromise: undefined,
      knownSshMachines: new Map<string, any>(),
      sshBridgeFrame: null,
      sshBridgeListening: false,
    },
    handlers,
    host: () => host,
  } as HostContext;
  ctx.api = createApiClient({
    backendUrl,
    getActiveId: () => ctx.session.activeId,
    reloadWorkspaces: () => ctx.workspace.loadWorkspaces(),
  });
  ctx.socket = createSocketChannel({
    backendUrl,
    getActiveId: () => ctx.session.activeId,
    handlers,
    ensureWorkspace: () => ctx.workspace.loadWorkspaces(),
  });
  ctx.workspace = createWorkspaceModule(ctx);
  ctx.ssh = createSshModule(ctx);
  const host: HostApi = {
    platform: "web",
    ...ctx.workspace.api,
    ...createFilesModule(ctx),
    ...createChatBridgeModule(),
    ...ctx.ssh.api,
    ...createProvidersModule(ctx),
    ...createOperationsModule(ctx),
  };
  ctx.ssh.installSshBridge();
  return host;
}
