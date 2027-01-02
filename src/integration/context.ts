import type {
  ApplyState,
  Handler,
  HostApi,
  LocalInferenceInfo,
  ModelState,
  PlanPanelState,
  ProjectInfo,
  ProjectState,
  WorkbenchContext,
  WorkbenchQuery,
} from "./types.ts";

export interface HostSession {
  workspaces: ProjectInfo[];
  activeId: string | null;
  noActiveWorkspace: boolean;
  recentFolders: { path: string; name: string }[];
  chatFrameReloaded: boolean;
  capsPromise: Promise<any> | undefined;
  knownSshMachines: Map<string, any>;
  sshBridgeFrame: HTMLIFrameElement | null;
  sshBridgeListening: boolean;
}

export interface HostHandlers {
  filesChanged: Handler<string>[];
  projects: Handler<ProjectState>[];
  context: ((id: string, q: WorkbenchQuery) => WorkbenchContext)[];
  command: Handler<string>[];
  openFile: Handler<{ filepath: string; txId?: string }>[];
  insertText: Handler<string>[];
  applyState: Handler<ApplyState>[];
  modelState: Handler<ModelState>[];
  planState: Handler<PlanPanelState>[];
  shellStarted: Handler<{ runId: string; kind: string }>[];
  sshStatus: (() => void)[];
}

export interface SocketChannel {
  connect(): void;
  close(): void;
  send(messageType: string, data: unknown, messageId?: string): boolean;
  request(messageType: string, data: unknown, timeoutMs?: number): Promise<any>;
  sendAndWait(messageType: string, data: unknown, timeoutMs: number): Promise<any>;
}

export interface WorkspaceModule {
  api: Pick<
    HostApi,
    | "info"
    | "projects"
    | "activate"
    | "closeProject"
    | "browseFolders"
    | "openFolderPath"
    | "openFolder"
    | "openRecent"
    | "recent"
    | "forgetRecent"
  >;
  loadWorkspaces(): Promise<ProjectState>;
  replaceFolder(path: string): Promise<ProjectInfo>;
  workspaceId(): Promise<string>;
  filePath(path: string): string;
  capabilities(refresh?: boolean): Promise<any>;
  localInference(refresh?: boolean): Promise<LocalInferenceInfo | undefined>;
}

export interface SshModule {
  api: Pick<HostApi, "sshHosts" | "connectSsh" | "setSshConnected" | "onSshStatus">;
  installSshBridge(): void;
}

export interface HostContext {
  backendUrl: string;
  session: HostSession;
  handlers: HostHandlers;
  api(
    path: string,
    init?: RequestInit,
    retried?: boolean,
    timeoutMs?: number,
  ): Promise<any>;
  socket: SocketChannel;
  workspace: WorkspaceModule;
  ssh: SshModule;
  host(): HostApi;
}
