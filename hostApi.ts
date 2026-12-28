export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface AutocompleteInput {
  isUntitledFile: boolean;
  completionId: string;
  filepath: string;
  pos: Position;
  recentlyVisitedRanges: unknown[];
  recentlyEditedRanges: unknown[];
  manuallyPassFileContents?: string;
  manuallyPassPrefix?: string;
  selectedCompletionInfo?: { text: string; range: Range };
  injectDetails?: string;
}

export interface CompletionSuggestion {
  text: string;
  replaces?: { startLine: number; text: string };
}

export interface Problem {
  filepath: string;
  message: string;
  range: Range;
}

export type WorkbenchQuery =
  | { kind: "current" }
  | { kind: "open" }
  | { kind: "problems"; fileUri?: string }
  | { kind: "terminal" };

export interface WorkbenchContext {
  current?: { path: string; contents: string; isUntitled: boolean };
  open?: string[];
  problems?: Problem[];
  terminal?: string;
}

export interface Entry {
  name: string;
  isDir: boolean;
}

export interface WorkspaceSearchResult {
  filepath: string;
  lineNumber: number;
  text: string;
}

export interface ApplyState {
  streamId: string;
  sessionId?: string;
  restored?: boolean;
  status: string;
  filepath?: string;
  fileContent?: string;
  originalFileContent?: string;
  txId?: string;
  workspaceId?: string;
  engineGeneration?: number;
  kind?: "create" | "modify";
  txOutcome?: string;
}

export interface ProjectInfo {
  id: string;
  path: string;
  name: string;
}

export interface ReviewState {
  sessionId: string;
  txIds: string[];
}

export interface PlanPanelTaskState {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "completed" | "blocked";
  checkLabel?: string;
  reviewDiff?: string;
  reviewSnapshot?: string;
  acceptDisabled?: boolean;
}

export interface PlanPanelState {
  sessionId: string;
  completed: number;
  total: number;
  tasks: PlanPanelTaskState[];
  markdownPath?: string;
  showAction: boolean;
  actionLabel?: string;
  actionDisabled?: boolean;
  error?: string;
  running?: boolean;
}

export interface ProjectState {
  activeId: string | null;
  reviewState?: ReviewState;
  planState?: PlanPanelState;
  mode?: string;
  projects: ProjectInfo[];
}

export type SshConnection =
  | { mode: "existing"; localPort: number }
  | {
      mode: "managed";
      host: string;
      user?: string;
      sshPort?: number;
      remotePort: number;
      localPort?: number;
      autoConnect: boolean;
      startOllama?: boolean;
    };

export interface SshStatus {
  state: "connecting" | "connected" | "offline" | "failed" | "disconnected";
  port?: number;
  detail: string;
  authRequired?: boolean;
  approvalUrl?: string;
}

export interface ProviderInfo {
  id: string;
  provider: string;
  title: string;
  models: string[];
  modelOverrides?: Record<
    string,
    { contextLength?: number; maxTokens?: number }
  >;
  apiBase?: string;
  hasKey: boolean;
  ssh?: SshConnection;
  sshStatus?: SshStatus;
}

export interface PlaintextSecretInfo {
  id: string;
  source: string;
  label: string;
  secretName: string;
  secretRef: string;
  hasKey: boolean;
  replacesExisting: boolean;
}

export interface SettingsInfo {
  ollamaUrl: string;
  configPath: string;
  canStoreKeys: boolean;
  providers: ProviderInfo[];
}

export interface ChatModel {
  key?: string;
  title: string;
  provider: string;
  apiBase?: string;
  origin?: "ssh";
  originName?: string;
}

export interface ChatModels {
  models: ChatModel[];
  selected: string | null;
}

export interface ModelState {
  roles: Record<string, ChatModels>;
  autoCompact: { enabled: boolean; thresholdPercent: number };
  profiles: { id: string; title: string }[];
  selectedProfileId: string | null;
  save?: "saving" | "saved" | "failed";
}

export interface ShellOutcome {
  runId?: string;
  kind: string;
  exitCode?: number | null;
  signal?: string | null;
  stdout?: string;
  stderr?: string;
  truncated?: { stdout: boolean; stderr: boolean };
  durationMs?: number;
  killReason?: "timeout" | "cancelled";
  error?: string;
  errorCode?: string;
}

export interface GitFileChange {
  path: string;
  origPath?: string;
  index: string;
  worktree: string;
  additions?: number;
  deletions?: number;
}

export interface GitState {
  isRepo: boolean;
  gitMissing?: boolean;
  branch: string;
  detached: boolean;
  head?: string;
  upstream?: string;
  protectedBranch?: boolean;
  ahead: number;
  behind: number;
  files: GitFileChange[];
  truncated: boolean;
  branches: string[];
  history: {
    hash: string;
    shortHash: string;
    subject: string;
    author: string;
    date: string;
  }[];
  stashes: { index: number; message: string }[];
  error?: string;
}

export type GitRequest =
  | { action: "state" }
  | { action: "diff"; path: string; staged: boolean }
  | { action: "stage" | "unstage"; path: string }
  | { action: "discard" | "deleteUntracked"; path: string; confirm: boolean }
  | {
      action: "stageHunk" | "unstageHunk" | "discardHunk";
      path: string;
      patch: string;
      confirm?: boolean;
    }
  | { action: "commit"; message: string }
  | { action: "switchBranch"; name: string; create?: boolean }
  | { action: "fetch" | "pull" }
  | { action: "push"; confirmProtected?: boolean }
  | { action: "commitDiff"; hash: string }
  | { action: "stashPush"; message?: string }
  | {
      action: "stashApply" | "stashPop" | "stashDrop";
      index: number;
      confirm?: boolean;
    };

export interface GitResult {
  ok: boolean;
  message?: string;
  state?: GitState;
  diff?: {
    path: string;
    staged: boolean;
    original: string;
    modified: string;
    hunks: {
      path: string;
      header: string;
      patch: string;
      additions: number;
      deletions: number;
    }[];
    binary: boolean;
  };
  commitDiff?: { hash: string; text: string };
}

export interface HostApi {
  info(): Promise<{ path: string; name: string; branch: string }>;
  list(dir: string): Promise<Entry[]>;
  searchWorkspace(
    query: string,
    maxResults?: number,
  ): Promise<WorkspaceSearchResult[]>;
  watchDirs(dirs: string[]): void;
  onFilesChanged(handler: (dir: string) => void): void;
  read(path: string): Promise<string>;
  readImage(path: string): Promise<{ dataUrl: string; size: number }>;
  readPdf(path: string): Promise<Uint8Array>;
  write(path: string, content: string): Promise<void>;
  createFile(path: string, content: string): Promise<void>;
  renameFile(oldPath: string, newPath: string): Promise<void>;
  deleteFile(path: string): Promise<void>;
  complete(
    projectId: string,
    input: AutocompleteInput,
  ): Promise<CompletionSuggestion[]>;
  fileEdited(projectId: string, edit: unknown): void;
  layout(rect: { x: number; y: number; width: number; height: number }): void;
  setChatVisible(visible: boolean): void;
  tabChanged(
    projectId: string,
    change: "opened" | "closed",
    fileUri: string,
  ): void;
  sendToChat(messageType: string, data: unknown): void;
  settleDiff(
    accept: boolean,
    settle: { sessionId: string; txId: string; workspaceId: string },
  ): void;
  reviewDiff(review: {
    sessionId: string;
    txId: string;
    workspaceId: string;
    content: string;
  }): void;
  projects(): Promise<ProjectState>;
  activate(id: string | null): Promise<void>;
  closeProject(id: string): Promise<void>;
  openFolder(): Promise<void>;
  openRecent(path: string): Promise<void>;
  recent(): Promise<{ path: string; name: string; exists: boolean }[]>;
  forgetRecent(path: string): Promise<void>;
  ollamaStatus(url?: string): Promise<{ url: string; models: string[] | null }>;
  settings(): Promise<SettingsInfo>;
  toggleTheme(): Promise<void>;
  setOllama(url: string): Promise<void>;
  saveProvider(
    provider: unknown,
  ): Promise<{ hasKey: boolean; persisted: boolean; warning?: string }>;
  removeProvider(id: string): Promise<{ removed: boolean; hasKey: boolean }>;
  testProvider(id: string): Promise<{ ok: boolean; detail: string }>;
  setSshConnected(id: string, connected: boolean): Promise<void>;
  onSshStatus(handler: () => void): void;
  readLogs(): Promise<string>;
  copyLogs(): Promise<{ ok: boolean }>;
  saveLogs(): Promise<{ ok: boolean; path?: string }>;
  listPlaintextSecrets(): Promise<PlaintextSecretInfo[]>;
  migratePlaintextSecret(id: string): Promise<
    | { ok: true; migrated: string; remaining: PlaintextSecretInfo[] }
    | {
        ok: false;
        skipped: true;
        reason: "encryption-unavailable" | "not-found" | "rewrite-failed";
        message: string;
        remaining: PlaintextSecretInfo[];
      }
  >;
  git(request: GitRequest): Promise<GitResult>;
  shellRunArgv(request: unknown): Promise<ShellOutcome>;
  shellRunRawShell(request: unknown): Promise<ShellOutcome>;
  shellCancel(runId: string): Promise<boolean>;
  onShellStarted(
    handler: (started: { runId: string; kind: string }) => void,
  ): void;
  onProjects(handler: (state: ProjectState) => void): void;
  onContextRequest(
    handler: (projectId: string, query: WorkbenchQuery) => WorkbenchContext,
  ): void;
  onCommand(handler: (command: string) => void): void;
  onOpenFile(
    handler: (file: { filepath: string; txId?: string }) => void,
  ): void;
  onInsertText(handler: (text: string) => void): void;
  onApplyState(handler: (state: ApplyState) => void): void;
  onModelState(handler: (state: ModelState) => void): void;
  onPlanState(handler: (state: PlanPanelState) => void): void;
  platform: string;
  popupMenu(label: string, x: number, y: number): void;
}

type Handler<T> = (value: T) => void;

function configValue(key: string): string {
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get(key);
  if (fromUrl) {
    localStorage.setItem(`akho.${key}`, fromUrl);
    return fromUrl;
  }
  return localStorage.getItem(`akho.${key}`) ?? "";
}

export function createHostApi(): HostApi {
  const backendUrl = configValue("backend").replace(/\/$/, "");
  let token = configValue("token");
  let workspaces: ProjectInfo[] = [];
  let activeId: string | null = localStorage.getItem("akho.activeWorkspace");
  const closed = new Set<string>();
  const forgotten = new Set<string>(
    JSON.parse(localStorage.getItem("akho.forgotten") ?? "[]"),
  );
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
  let socket: WebSocket | undefined;
  let socketWorkspace = "";
  const pending = new Map<string, (data: unknown) => void>();

  function unavailable(name: string): never {
    throw new Error(
      `${name} is not available yet: akho-backend has no endpoint for it`,
    );
  }

  async function api(path: string, init: RequestInit = {}): Promise<any> {
    const response = await fetch(`${backendUrl}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
    if (response.status === 401) {
      const entered = window.prompt("Akho backend token");
      if (entered) {
        token = entered;
        localStorage.setItem("akho.token", entered);
        return api(path, init);
      }
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(body.error ?? `backend ${response.status}`);
    }
    return body;
  }

  function state(): ProjectState {
    return {
      activeId,
      projects: workspaces.filter((w) => !closed.has(w.id)),
    };
  }

  function notifyProjects() {
    const current = state();
    for (const handler of handlers.projects) handler(current);
  }

  function sendEnvelope(
    messageType: string,
    data: unknown,
    messageId?: string,
  ) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(
      JSON.stringify({
        messageType,
        messageId: messageId ?? crypto.randomUUID(),
        data,
        schemaVersion: 1,
        workspaceId: activeId ?? undefined,
      }),
    );
    return true;
  }

  function connectSocket() {
    if (!activeId || socketWorkspace === activeId) return;
    socket?.close();
    socketWorkspace = activeId;
    const base = backendUrl
      ? backendUrl.replace(/^http/, "ws")
      : `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
    socket = new WebSocket(
      `${base}/ws?workspace=${encodeURIComponent(activeId)}`,
    );
    socket.onmessage = (event) => {
      let msg: any;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const resolve = pending.get(msg.messageId);
      if (resolve) {
        pending.delete(msg.messageId);
        resolve(msg.data);
        return;
      }
      switch (msg.messageType) {
        case "desktop/planState":
          handlers.planState.forEach((h) => h(msg.data));
          break;
        case "desktop/modelState":
          handlers.modelState.forEach((h) => h(msg.data));
          break;
        case "desktop/applyState":
        case "applyState":
          handlers.applyState.forEach((h) => h(msg.data));
          break;
        case "desktop/openFile":
        case "openFile":
          handlers.openFile.forEach((h) => h(msg.data));
          break;
        case "desktop/insertText":
        case "insertText":
          handlers.insertText.forEach((h) => h(msg.data));
          break;
        case "desktop/command":
          handlers.command.forEach((h) => h(msg.data));
          break;
        case "files/changed":
          handlers.filesChanged.forEach((h) => h(msg.data?.dir ?? "."));
          break;
        case "desktop/context": {
          const result = handlers.context[0]?.(activeId ?? "", msg.data);
          sendEnvelope("desktop/context", result ?? {}, msg.messageId);
          break;
        }
      }
    };
    socket.onclose = () => {
      if (socketWorkspace === activeId) socketWorkspace = "";
    };
  }

  async function loadWorkspaces(): Promise<ProjectState> {
    const body = await api("/api/workspaces");
    workspaces = body.workspaces ?? [];
    if (!workspaces.some((w) => w.id === activeId)) {
      activeId = workspaces[0]?.id ?? null;
    }
    if (activeId) localStorage.setItem("akho.activeWorkspace", activeId);
    connectSocket();
    return state();
  }

  function activeWorkspace(): ProjectInfo {
    const found = workspaces.find((w) => w.id === activeId);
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

  const host: HostApi = {
    platform: "web",
    async info() {
      await loadWorkspaces();
      const workspace = activeWorkspace();
      return { path: workspace.path, name: workspace.name, branch: "" };
    },
    async list(dir) {
      const body = await api(
        `/api/workspaces/${activeId}/files?path=${encodeURIComponent(dir)}`,
      );
      return body.entries ?? [];
    },
    async searchWorkspace(query, maxResults = 200) {
      const results: WorkspaceSearchResult[] = [];
      const queue = ["."];
      let read = 0;
      while (queue.length && results.length < maxResults && read < 500) {
        const dir = queue.shift()!;
        for (const entry of await host.list(dir)) {
          const path = dir === "." ? entry.name : `${dir}/${entry.name}`;
          if (entry.isDir) {
            queue.push(path);
            continue;
          }
          read++;
          const content = await host.read(path).catch(() => "");
          content.split("\n").forEach((text, index) => {
            if (text.includes(query) && results.length < maxResults) {
              results.push({ filepath: path, lineNumber: index + 1, text });
            }
          });
        }
      }
      return results;
    },
    watchDirs() {},
    onFilesChanged(handler) {
      handlers.filesChanged.push(handler);
    },
    async read(path) {
      const body = await api(
        `/api/workspaces/${activeId}/file?path=${encodeURIComponent(filePath(path))}`,
      );
      return body.content ?? "";
    },
    async readImage() {
      return unavailable("readImage");
    },
    async readPdf() {
      return unavailable("readPdf");
    },
    async write(path, content) {
      await api(
        `/api/workspaces/${activeId}/file?path=${encodeURIComponent(filePath(path))}`,
        { method: "PUT", body: JSON.stringify({ content }) },
      );
      handlers.filesChanged.forEach((h) => h("."));
    },
    async createFile(path, content) {
      await host.write(path, content);
    },
    async renameFile() {
      return unavailable("renameFile");
    },
    async deleteFile() {
      return unavailable("deleteFile");
    },
    async complete(_projectId, input) {
      return new Promise((resolve) => {
        const messageId = crypto.randomUUID();
        const timer = setTimeout(() => {
          pending.delete(messageId);
          resolve([]);
        }, 10000);
        pending.set(messageId, (data: any) => {
          clearTimeout(timer);
          resolve(Array.isArray(data) ? data : (data?.completions ?? []));
        });
        if (!sendEnvelope("autocomplete/complete", input, messageId)) {
          clearTimeout(timer);
          pending.delete(messageId);
          resolve([]);
        }
      });
    },
    fileEdited(_projectId, edit) {
      sendEnvelope("files/smallEdit", edit);
    },
    layout() {},
    setChatVisible(visible) {
      window.parent?.postMessage(
        { type: "akho/setChatVisible", visible },
        location.origin,
      );
    },
    tabChanged(_projectId, change, fileUri) {
      sendEnvelope(change === "opened" ? "files/opened" : "files/closed", {
        filepath: fileUri,
      });
    },
    sendToChat(messageType, data) {
      window.parent?.postMessage(
        { type: "akho/chat", messageType, data },
        location.origin,
      );
      sendEnvelope(messageType, data);
    },
    settleDiff(accept, settle) {
      sendEnvelope("desktop/settleReview", { accept, ...settle });
    },
    reviewDiff(review) {
      sendEnvelope("editTx/review", review);
    },
    projects: loadWorkspaces,
    async activate(id) {
      activeId = id;
      if (id) {
        closed.delete(id);
        localStorage.setItem("akho.activeWorkspace", id);
        connectSocket();
      }
      notifyProjects();
    },
    async closeProject(id) {
      closed.add(id);
      if (activeId === id) {
        activeId = workspaces.find((w) => !closed.has(w.id))?.id ?? null;
      }
      notifyProjects();
    },
    async openFolder() {
      const path = window.prompt(
        "Workspace path on the backend host, under AKHO_WORKSPACE_ROOT",
      );
      if (!path) return;
      const body = await api("/api/workspaces", {
        method: "POST",
        body: JSON.stringify({ path }),
      });
      await loadWorkspaces();
      await host.activate(body.workspace.id);
    },
    async openRecent(path) {
      const body = await api("/api/workspaces", {
        method: "POST",
        body: JSON.stringify({ path }),
      });
      await loadWorkspaces();
      await host.activate(body.workspace.id);
    },
    async recent() {
      await loadWorkspaces();
      return workspaces
        .filter((w) => !forgotten.has(w.path))
        .map((w) => ({ path: w.path, name: w.name, exists: true }));
    },
    async forgetRecent(path) {
      forgotten.add(path);
      localStorage.setItem("akho.forgotten", JSON.stringify([...forgotten]));
    },
    async ollamaStatus(url) {
      return { url: url ?? "", models: null };
    },
    async settings() {
      return {
        ollamaUrl: "",
        configPath: "",
        canStoreKeys: false,
        providers: [],
      };
    },
    async toggleTheme() {
      document.body.classList.toggle("light");
    },
    async setOllama() {
      return unavailable("setOllama");
    },
    async saveProvider() {
      return unavailable("saveProvider");
    },
    async removeProvider() {
      return unavailable("removeProvider");
    },
    async testProvider() {
      return unavailable("testProvider");
    },
    async setSshConnected() {
      return unavailable("setSshConnected");
    },
    onSshStatus(handler) {
      handlers.sshStatus.push(handler);
    },
    async readLogs() {
      return "Backend logs are not exposed by akho-backend yet.";
    },
    async copyLogs() {
      await navigator.clipboard?.writeText(await host.readLogs());
      return { ok: true };
    },
    async saveLogs() {
      return { ok: false };
    },
    async listPlaintextSecrets() {
      return [];
    },
    async migratePlaintextSecret() {
      return unavailable("migratePlaintextSecret");
    },
    async git() {
      return unavailable("git");
    },
    async shellRunArgv() {
      return unavailable("shell");
    },
    async shellRunRawShell() {
      return unavailable("shell");
    },
    async shellCancel() {
      return false;
    },
    onShellStarted(handler) {
      handlers.shellStarted.push(handler);
    },
    onProjects(handler) {
      handlers.projects.push(handler);
    },
    onContextRequest(handler) {
      handlers.context.push(handler);
    },
    onCommand(handler) {
      handlers.command.push(handler);
      window.addEventListener("message", (event) => {
        if (event.origin !== location.origin) return;
        if (event.data?.type === "akho/command") handler(event.data.command);
        if (event.data?.type === "akho/openFile") {
          handlers.openFile.forEach((h) => h(event.data.file));
        }
        if (event.data?.type === "akho/insertText") {
          handlers.insertText.forEach((h) => h(event.data.text));
        }
      });
    },
    onOpenFile(handler) {
      handlers.openFile.push(handler);
    },
    onInsertText(handler) {
      handlers.insertText.push(handler);
    },
    onApplyState(handler) {
      handlers.applyState.push(handler);
    },
    onModelState(handler) {
      handlers.modelState.push(handler);
    },
    onPlanState(handler) {
      handlers.planState.push(handler);
    },
    popupMenu() {},
  };
  return host;
}
