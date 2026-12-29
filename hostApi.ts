export function ansiToHtml(text: string): string {
  const colors: Record<string, string> = { "30": "#555", "31": "#e5534b", "32": "#3fb950", "33": "#d29922", "34": "#58a6ff", "35": "#bc8cff", "36": "#39c5cf", "37": "#e6edf3", "90": "#8b949e", "91": "#ff7b72", "92": "#56d364", "93": "#e3b341", "94": "#79c0ff", "95": "#d2a8ff", "96": "#56d4dd", "97": "#fff" };
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const palette = (n: number) => n < 16 ? colors[String(n < 8 ? 30 + n : 90 + n - 8)] : n > 231 ? `rgb(${8 + (n - 232) * 10},${8 + (n - 232) * 10},${8 + (n - 232) * 10})` : `rgb(${[0, 95, 135, 175, 215, 255][Math.floor((n - 16) / 36)]},${[0, 95, 135, 175, 215, 255][Math.floor(((n - 16) % 36) / 6)]},${[0, 95, 135, 175, 215, 255][(n - 16) % 6]})`;
  let html = "";
  let color = "";
  let background = "";
  let bold = false;
  let open = false;
  const close = () => { if (open) { html += "</span>"; open = false; } };
  for (const part of text.split(/(\u001b\[[0-9;]*m|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b\[[0-9;?]*[A-Za-z])/g)) {
    const m = part.match(/^\u001b\[([0-9;]*)m$/);
    if (!m) {
      if (!part || part.startsWith("\u001b")) continue;
      if ((color || background || bold) && !open) {
        html += `<span style="${color ? `color:${color};` : ""}${background ? `background:${background};` : ""}${bold ? "font-weight:bold" : ""}">`;
        open = true;
      }
      html += esc(part);
      continue;
    }
    close();
    const codes = m[1].split(";").filter(Boolean).map(Number);
    if (!codes.length) codes.push(0);
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (code === 0) { color = ""; background = ""; bold = false; }
      else if (code === 1) bold = true;
      else if (code === 22) bold = false;
      else if (code === 39) color = "";
      else if (code === 49) background = "";
      else if (colors[String(code)]) color = colors[String(code)];
      else if (code >= 40 && code <= 47) background = colors[String(code - 10)];
      else if (code >= 100 && code <= 107) background = colors[String(code - 10)];
      else if ((code === 38 || code === 48) && codes[i + 1] === 5 && codes[i + 2] !== undefined) {
        if (code === 38) color = palette(codes[i + 2]); else background = palette(codes[i + 2]);
        i += 2;
      } else if ((code === 38 || code === 48) && codes[i + 1] === 2 && codes[i + 4] !== undefined) {
        const rgb = `rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})`;
        if (code === 38) color = rgb; else background = rgb;
        i += 4;
      }
    }
  }
  close();
  return html;
}

export function stripAnsi(text: string): string {
  return text
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");
}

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
    // A token in the URL is used in memory for this page load only:
    // never persisted, and stripped from the address bar below.
    if (key !== "token") localStorage.setItem(`akho.${key}`, fromUrl);
    return fromUrl;
  }
  if (key === "token") return sessionStorage.getItem("akho.token") ?? "";
  return localStorage.getItem(`akho.${key}`) ?? "";
}

export function createHostApi(): HostApi {
  const backendUrl = configValue("backend").replace(/\/$/, "");
  let token = configValue("token");
  localStorage.removeItem("akho.token");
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
  const pending = new Map<
    string,
    { resolve: (data: any) => void; reject: (error: Error) => void }
  >();

  function unavailable(name: string, detail: string): never {
    throw new Error(
      `${name}: akho-backend has no endpoint for this yet (${detail}). ` +
        "Nothing was changed.",
    );
  }

  async function requestEnvelope(
    messageType: string,
    data: unknown,
    timeoutMs = 15000,
  ): Promise<any> {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      await loadWorkspaces().catch(() => undefined);
    }
    const deadline = Date.now() + 5000;
    while (
      (!socket || socket.readyState !== WebSocket.OPEN) &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      throw new Error("akho-backend WebSocket is not connected");
    }
    return new Promise((resolve, reject) => {
      const messageId = crypto.randomUUID();
      const timer = setTimeout(() => {
        pending.delete(messageId);
        reject(new Error(`akho-backend did not answer ${messageType}`));
      }, timeoutMs);
      pending.set(messageId, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      if (!sendEnvelope(messageType, data, messageId)) {
        clearTimeout(timer);
        pending.delete(messageId);
        reject(new Error("akho-backend WebSocket is not connected"));
      }
    });
  }

  interface CustomProviderModel {
    name: string;
    model: string;
    apiBase: string;
    hasKey: boolean;
    contextLength?: number;
  }

  function providerId(entry: CustomProviderModel): string {
    return JSON.stringify({
      name: entry.name,
      model: entry.model,
      apiBase: entry.apiBase,
    });
  }

  function parseProviderId(id: string): CustomProviderModel {
    try {
      const parsed = JSON.parse(id);
      if (parsed?.name && parsed?.model && parsed?.apiBase) return parsed;
    } catch {}
    throw new Error("unknown provider entry; reopen Settings and retry");
  }

  function ollamaBase(url: string): string {
    const trimmed = url.trim().replace(/\/+$/, "");
    return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
  }

  function storedOllamaUrl(): string {
    return localStorage.getItem("akho.ollamaUrl") ?? "http://127.0.0.1:11434";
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
        sessionStorage.setItem("akho.token", entered);
        return api(path, init);
      }
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = body.error ?? `backend ${response.status}`;
      throw new Error(
        body.capability
          ? `${body.capability} deferred (501): ${detail}`
          : detail,
      );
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
      const waiter = pending.get(msg.messageId);
      if (waiter) {
        pending.delete(msg.messageId);
        const data = msg.data;
        if (data && typeof data === "object" && "status" in data) {
          if (data.status === "error") {
            waiter.reject(new Error(data.error ?? "backend error"));
          } else {
            waiter.resolve(data.content ?? data);
          }
        } else {
          waiter.resolve(data);
        }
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
      for (const waiter of pending.values()) {
        waiter.reject(new Error("akho-backend WebSocket closed"));
      }
      pending.clear();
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

  let capsPromise: Promise<any> | undefined;
  function capabilities(): Promise<any> {
    capsPromise ??= api("/api/capabilities").catch(() => null);
    return capsPromise;
  }

  async function workspaceId(): Promise<string> {
    if (!activeId || !workspaces.length)
      await loadWorkspaces().catch(() => undefined);
    if (!activeId) throw new Error("no workspace selected");
    return activeId;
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
    async readImage(path) {
      const body = await api(
        `/api/workspaces/${await workspaceId()}/binary?path=${encodeURIComponent(filePath(path))}`,
      );
      return {
        dataUrl: `data:${body.contentType};base64,${body.base64}`,
        size: body.size ?? 0,
      };
    },
    async readPdf(path) {
      const body = await api(
        `/api/workspaces/${await workspaceId()}/binary?path=${encodeURIComponent(filePath(path))}`,
      );
      const binary = atob(body.base64 ?? "");
      return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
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
    async renameFile(oldPath, newPath) {
      await api(
        `/api/workspaces/${await workspaceId()}/file?path=${encodeURIComponent(filePath(oldPath))}`,
        {
          method: "PATCH",
          body: JSON.stringify({ newPath: filePath(newPath) }),
        },
      );
      handlers.filesChanged.forEach((h) => h("."));
    },
    async deleteFile(path) {
      await api(
        `/api/workspaces/${await workspaceId()}/file?path=${encodeURIComponent(filePath(path))}`,
        { method: "DELETE" },
      );
      handlers.filesChanged.forEach((h) => h("."));
    },
    async complete(_projectId, input) {
      return new Promise((resolve) => {
        const messageId = crypto.randomUUID();
        const timer = setTimeout(() => {
          pending.delete(messageId);
          resolve([]);
        }, 10000);
        pending.set(messageId, {
          resolve: (data: any) => {
            clearTimeout(timer);
            resolve(Array.isArray(data) ? data : (data?.completions ?? []));
          },
          reject: () => {
            clearTimeout(timer);
            resolve([]);
          },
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
      const frame = document.getElementById(
        "chat-frame",
      ) as HTMLIFrameElement | null;
      if (frame) frame.style.visibility = visible ? "" : "hidden";
      frame?.contentWindow?.postMessage(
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
      const frame = document.getElementById(
        "chat-frame",
      ) as HTMLIFrameElement | null;
      frame?.contentWindow?.postMessage(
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
      const target = url?.trim() || storedOllamaUrl();
      try {
        const result = await requestEnvelope("config/testCustomProvider", {
          apiBase: ollamaBase(target),
        });
        return {
          url: target,
          models: result?.ok ? (result.models ?? []) : null,
        };
      } catch {
        return { url: target, models: null };
      }
    },
    async settings() {
      const entries: CustomProviderModel[] = await requestEnvelope(
        "config/listCustomProviderModels",
        undefined,
      );
      return {
        ollamaUrl: storedOllamaUrl(),
        configPath: "akho-backend server-side config",
        canStoreKeys: false,
        providers: (entries ?? []).map((entry) => ({
          id: providerId(entry),
          provider: "openai",
          title: entry.name,
          models: [entry.model],
          apiBase: entry.apiBase,
          hasKey: Boolean(entry.hasKey),
        })),
      };
    },
    async toggleTheme() {
      document.body.classList.toggle("light");
    },
    async setOllama(url) {
      const parsed = new URL(url.trim());
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("Ollama URL must be http(s)");
      }
      // Editor-local probe address only; chat models follow the
      // backend OLLAMA_URL environment, which has no settings endpoint.
      localStorage.setItem("akho.ollamaUrl", url.trim().replace(/\/+$/, ""));
    },
    async saveProvider(input: any) {
      if (input?.ssh) {
        const caps = await capabilities();
        return unavailable(
          "ssh provider",
          caps?.ssh?.reason ??
            "SSH tunnels stay host-side; the backend holds no user SSH keys",
        );
      }
      if (input?.apiKey) {
        throw new Error(
          "provider key not saved: akho-backend has no secret store " +
            "endpoint, and plaintext keys are refused rather than " +
            "written to config. Supply the key via a backend " +
            "environment secret reference instead.",
        );
      }
      const models = (input?.models ?? [])
        .map((m: string) => String(m).trim())
        .filter(Boolean);
      let apiBase = String(input?.apiBase ?? "")
        .trim()
        .replace(/\/+$/, "");
      if (input?.provider === "ollama" && !models.length) {
        await host.setOllama(apiBase);
        return {
          hasKey: false,
          persisted: true,
          warning:
            "Ollama address saved for editor probing. Backend " +
            "OLLAMA_URL controls chat models; add a model name to " +
            "register it in backend config.",
        };
      }
      if (!apiBase) {
        throw new Error(
          "provider not saved: akho-backend custom providers require " +
            "an API base URL",
        );
      }
      if (input?.provider === "ollama") apiBase = ollamaBase(apiBase);
      if (!models.length) {
        throw new Error("provider not saved: add at least one model name");
      }
      const name = String(input?.title ?? "Custom provider").trim();
      const original = input?.id ? parseProviderId(input.id) : undefined;
      for (const [index, model] of models.entries()) {
        const result =
          original && index === 0
            ? await requestEnvelope("config/updateCustomProviderModel", {
                original: {
                  name: original.name,
                  model: original.model,
                  apiBase: original.apiBase,
                },
                name,
                apiBase,
                model,
                clearKey: Boolean(input?.clearKey) || undefined,
              })
            : await requestEnvelope("config/addCustomProviderModel", {
                name,
                apiBase,
                model,
              });
        if (
          result?.error ||
          result?.added === false ||
          result?.updated === false
        ) {
          throw new Error(result.error ?? "backend refused the provider");
        }
      }
      return { hasKey: false, persisted: true };
    },
    async removeProvider(id) {
      const entry = parseProviderId(id);
      const result = await requestEnvelope("config/removeCustomProviderModel", {
        name: entry.name,
        model: entry.model,
        apiBase: entry.apiBase,
      });
      if (result?.error) throw new Error(result.error);
      return { removed: Boolean(result?.removed), hasKey: false as const };
    },
    async testProvider(id) {
      const entry = parseProviderId(id);
      const result = await requestEnvelope("config/testCustomProvider", {
        apiBase: entry.apiBase,
      });
      return result?.ok
        ? {
            ok: true,
            detail: `Connected · ${result.models?.length ?? 0} models`,
          }
        : {
            ok: false,
            detail: result?.error?.message ?? "provider test failed",
          };
    },
    async setSshConnected(_id, connected) {
      if (!connected) {
        const status = await api("/api/ssh/status").catch(() => null);
        if (status && status.capability === false) return;
      }
      await api("/api/ssh/connect", { method: "POST", body: "{}" });
    },
    onSshStatus(handler) {
      handlers.sshStatus.push(handler);
    },
    async readLogs() {
      const body = await api("/api/logs");
      return (body.lines ?? []).join("\n");
    },
    async copyLogs() {
      await navigator.clipboard?.writeText(stripAnsi(await host.readLogs()));
      return { ok: true };
    },
    async saveLogs() {
      return { ok: false };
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
      const caps = await capabilities();
      if (caps?.git?.deferred?.includes(request.action)) {
        return {
          ok: false,
          message: `git ${request.action} deferred (501): ${caps.git.reason}`,
        };
      }
      try {
        return await api(`/api/workspaces/${await workspaceId()}/git`, {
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
      const id = await workspaceId();
      const started = await api(`/api/workspaces/${id}/shell/argv`, {
        method: "POST",
        body: JSON.stringify(request),
      });
      const runId = String(started.runId ?? "");
      handlers.shellStarted.forEach((h) => h({ runId, kind: "argv" }));
      for (;;) {
        const poll = await api(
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
      const caps = await capabilities();
      if (caps && caps.shell?.rawShell === false) {
        throw new Error(
          `shell.raw deferred (501): ${caps.shell.reason} Nothing was run.`,
        );
      }
      await api(`/api/workspaces/${await workspaceId()}/shell/raw`, {
        method: "POST",
        body: JSON.stringify(request),
      });
      throw new Error("shell.raw: backend accepted raw shell unexpectedly");
    },
    async shellCancel(runId) {
      const body = await api(
        `/api/workspaces/${await workspaceId()}/shell/cancel`,
        { method: "POST", body: JSON.stringify({ runId }) },
      ).catch(() => null);
      return Boolean(body?.cancelled);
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
