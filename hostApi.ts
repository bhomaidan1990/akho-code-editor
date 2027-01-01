import {
  ollamaParallelSaveRequest,
  parseOllamaParallelResult,
  type OllamaParallelResult,
  type OllamaParallelSettings,
} from "./ollamaParallelSettings.ts";
import {
  humanizeModelSlug,
  isPlaceholderModelAlias,
  modelDisplayName,
  modelDisplayNames,
  normalizeModelIdentity,
  scrubPlaceholderAliases,
  type ModelIdentity,
} from "./modelLocation.ts";

export type { ModelIdentity };

export type { OllamaParallelResult, OllamaParallelSettings };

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

export interface FolderListing {
  root: string;
  path: string;
  parent: string | null;
  warning?: string;
  entries: { name: string; path: string; isDir: boolean }[];
}

export interface SshHostInfo {
  host: string;
  user?: string;
  sshPort?: number;
  remotePort?: number;
  provider?: string;
  source?: string;
  connected: boolean;
  models: string[];
  displayName?: string;
  modelInfo?: Record<string, ModelIdentity>;
  inferenceUrl?: string;
  ollamaUrl?: string;
  approvalUrl?: string;
  error?: string;
  message?: string;
  state?: string;
}

export interface ProjectInfo {
  id: string;
  path: string;
  hostPath?: string;
  displayPath?: string;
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
  canDeletePlan?: boolean;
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
      provider?: string;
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
  local?: boolean;
  ssh?: SshConnection;
  sshStatus?: SshStatus;
  origin?: "ssh";
  originName?: string;
  modelInfo?: ModelIdentity;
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

export interface LocalInferenceInfo {
  provider: string;
  apiBase: string;
  hasKey: boolean;
  secretName?: string;
  secretRef?: string;
  models?: string[];
  modelInfo?: Record<string, ModelIdentity>;
}

export interface SettingsInfo {
  ollamaUrl: string;
  localInference?: LocalInferenceInfo;
  configPath: string;
  canStoreKeys: boolean;
  providers: ProviderInfo[];
  duplicateLocalProviderIds?: string[];
}

export interface ChatModel {
  key?: string;
  title: string;
  provider: string;
  apiBase?: string;
  origin?: "ssh";
  originName?: string;
  displayName?: string;
  device?: string;
  contextLength?: number;
  slot?: string | number;
  replica?: string | number;
  parallel?: string | number;
  accelerator?: string;
  modelInfo?: ModelIdentity;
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
    parents: string[];
    refs: string[];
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
  browseFolders(path?: string): Promise<FolderListing>;
  sshHosts(): Promise<SshHostInfo[]>;
  connectSsh(
    host: string,
    disconnect?: boolean,
    machine?: {
      user?: string;
      sshPort?: number;
      provider?: string;
      remotePort?: number;
      save?: boolean;
    },
  ): Promise<SshHostInfo>;
  openFolderPath(path: string): Promise<ProjectInfo>;
  openRecent(path: string): Promise<ProjectInfo>;
  recent(): Promise<{ path: string; name: string; exists: boolean }[]>;
  forgetRecent(path: string): Promise<void>;
  ollamaStatus(url?: string): Promise<{ url: string; models: string[] | null }>;
  ollamaParallel(scope: string): Promise<OllamaParallelResult>;
  saveOllamaParallel(settings: OllamaParallelSettings): Promise<OllamaParallelResult>;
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
  toolsStatus(): Promise<any>;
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
  terminalCreate(cols: number, rows: number): Promise<{ id: string }>;
  terminalInput(id: string, data: string): Promise<void>;
  terminalOutput(
    id: string,
    offset: number,
  ): Promise<{ data: string; offset: number; exited: number | null }>;
  terminalResize(id: string, cols: number, rows: number): Promise<void>;
  terminalKill(id: string): Promise<void>;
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
  let workspaces: ProjectInfo[] = [];
  let noActiveWorkspace =
    localStorage.getItem("akho.noActiveWorkspace") === "1";
  let activeId: string | null = noActiveWorkspace
    ? null
    : localStorage.getItem("akho.activeWorkspace");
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
  let socket: WebSocket | undefined;
  let chatFrameReloaded = false;
  let sshBridgeFrame: HTMLIFrameElement | null = null;
  let sshBridgeListening = false;
  const knownSshMachines = new Map<string, any>();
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
    provider?: string;
    apiBase: string;
    hasKey: boolean;
    contextLength?: number;
    modelOverrides?: ProviderInfo["modelOverrides"];
    origin?: "ssh";
    originName?: string;
    displayName?: string;
    device?: string;
    slot?: string | number;
    modelInfo?: ModelIdentity;
    metadata?: ModelIdentity;
    liveMetadata?: ModelIdentity;
  }

  function endpointDevice(apiBase?: string, local = false): string {
    if (local) return "This PC";
    try {
      const host = new URL(apiBase || "").hostname;
      return !host || host === "localhost" || host.startsWith("127.")
        ? "This PC"
        : host;
    } catch {
      return "This PC";
    }
  }

  function normalizeModels(raw: unknown, fallback: ModelIdentity = {}) {
    const list = Array.isArray(raw) ? raw : [];
    const identities = list
      .map((entry) => normalizeModelIdentity(entry, fallback))
      .filter((entry) => entry.id);
    const detailed = identities.filter(
      (entry) =>
        entry.displayName ||
        entry.contextLength ||
        entry.slot !== undefined ||
        entry.replica !== undefined ||
        entry.title,
    );
    return {
      models: identities.map((entry) => entry.id),
      identities,
      modelInfo: detailed.length
        ? Object.fromEntries(identities.map((entry) => [entry.id, entry]))
        : undefined,
    };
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

  function v1Base(url: string): string {
    const trimmed = url.trim().replace(/\/+$/, "");
    return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
  }

  function storedOllamaUrl(): string {
    const stored = localStorage.getItem("akho.ollamaUrl")?.trim() ?? "";
    if (!stored) return "";
    if (!URL.canParse(stored) || !/^https?:\/\//.test(stored)) {
      localStorage.removeItem("akho.ollamaUrl");
      return "";
    }
    return stored.replace(/\/+$/, "");
  }

  function isOldLocalDefault(apiBase: string): boolean {
    return /^https?:\/\/(127\.0\.0\.1|localhost):8888(\/v1)?\/?$/.test(
      apiBase,
    );
  }

  function isLoopbackApiBase(apiBase?: string): boolean {
    try {
      const host = new URL(apiBase || "").hostname.toLowerCase();
      return (
        host === "localhost" ||
        host.endsWith(".localhost") ||
        host.startsWith("127.") ||
        host === "::1" ||
        host === "[::1]" ||
        host === "host.docker.internal" ||
        host === "host.containers.internal"
      );
    } catch {
      return false;
    }
  }

  function genericLocalTitle(name?: string): boolean {
    return /^(local|local[- ]openai|openai-compatible|openai|custom provider|llamarack(?: \/ llama\.cpp)?|llama\.cpp)$/i.test(
      (name ?? "").trim(),
    );
  }

  function localProviderLabel(local: LocalInferenceInfo): string {
    return local.provider === "llamarack"
      ? "LlamaRack / llama.cpp"
      : local.provider;
  }

  function isCanonicalLocal(
    entry: CustomProviderModel,
    local: LocalInferenceInfo,
  ): boolean {
    return (
      entry.origin !== "ssh" &&
      String(entry.provider ?? "").toLowerCase() === local.provider &&
      Boolean(entry.apiBase) &&
      v1Base(entry.apiBase) === local.apiBase
    );
  }

  function isLegacyLocal(
    entry: CustomProviderModel,
    local: LocalInferenceInfo,
  ): boolean {
    const provider = String(entry.provider ?? "").toLowerCase();
    if (entry.origin === "ssh" || provider === "ollama") return false;
    if (isCanonicalLocal(entry, local)) return false;
    if (entry.apiBase && v1Base(entry.apiBase) === local.apiBase) return true;
    if (!isLoopbackApiBase(entry.apiBase)) return false;
    const modelMatches =
      entry.model === "AUTODETECT" ||
      Boolean(local.models?.includes(entry.model));
    const localProvider = [
      "",
      "llamarack",
      "llama.cpp",
      "openai",
      "openai-compatible",
      "local-openai",
    ].includes(provider);
    return (
      (isOldLocalDefault(entry.apiBase) &&
        (modelMatches || genericLocalTitle(entry.name) || localProvider)) ||
      (modelMatches && genericLocalTitle(entry.name) && localProvider)
    );
  }

  async function fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number,
    label: string,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted)
        throw new Error(
          `${label} timed out after ${Math.round(timeoutMs / 1000)}s. Check the backend and machine, then click Connect again.`,
        );
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function api(
    path: string,
    init: RequestInit = {},
    retried = false,
    timeoutMs = 0,
  ): Promise<any> {
    const request = {
      ...init,
      headers: {
        "content-type": "application/json",
        ...init.headers,
      },
    };
    const response = timeoutMs
      ? await fetchWithTimeout(
          `${backendUrl}${path}`,
          request,
          timeoutMs,
          path.includes("/ssh/") ? "SSH status" : "Backend request",
        )
      : await fetch(`${backendUrl}${path}`, request);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = body.error ?? `backend ${response.status}`;
      const stale = path.match(/^\/api\/workspaces\/([^/]+)\//);
      if (!retried && response.status === 404 && detail === "unknown workspace" && stale) {
        const previous = decodeURIComponent(stale[1]);
        await loadWorkspaces().catch(() => undefined);
        if (activeId && activeId !== previous) {
          return api(
            path.replace(
              `/api/workspaces/${stale[1]}/`,
              `/api/workspaces/${encodeURIComponent(activeId)}/`,
            ),
            init,
            true,
          );
        }
      }
      throw new Error(
        body.capability
          ? `${body.capability} deferred (501): ${detail}`
          : detail,
      );
    }
    return body;
  }

  function state(): ProjectState {
    const active = workspaces.find((w) => w.id === activeId);
    return { activeId, projects: active ? [active] : [] };
  }

  function rememberRecent(entry: ProjectInfo) {
    const path = entry.displayPath ?? entry.hostPath ?? entry.path;
    recentFolders = [
      { path, name: entry.name },
      ...recentFolders.filter((recent) => recent.path !== path),
    ].slice(0, 12);
    localStorage.setItem("akho.recentFolders", JSON.stringify(recentFolders));
  }

  function reloadChatFrame(id: string | null) {
    const frame = document.getElementById(
      "chat-frame",
    ) as HTMLIFrameElement | null;
    if (!frame) return;
    frame.src = id
      ? `/chat/?workspace=${encodeURIComponent(id)}&reload=${Date.now()}`
      : "about:blank";
    installSshBridge();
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
    const previous = socket;
    if (previous?.readyState === WebSocket.OPEN) previous.close();
    else if (previous && previous.readyState === WebSocket.CONNECTING) {
      previous.onopen = () => previous.close();
    }
    socketWorkspace = activeId;
    const base = backendUrl
      ? backendUrl.replace(/^http/, "ws")
      : `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
    const current = new WebSocket(
      `${base}/ws?workspace=${encodeURIComponent(activeId)}`,
    );
    socket = current;
    current.onmessage = (event) => {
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
      switch (String(msg.messageType).replace(/^host\//, "desktop/")) {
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
    current.onclose = () => {
      if (socket !== current) return;
      socketWorkspace = "";
      for (const waiter of pending.values()) {
        waiter.reject(new Error("akho-backend WebSocket closed"));
      }
      pending.clear();
    };
  }

  function persistWorkspaceSelection() {
    localStorage.removeItem("akho.closedWorkspaces");
    localStorage.removeItem("akho.forgotten");
    if (activeId) {
      localStorage.setItem("akho.activeWorkspace", activeId);
      localStorage.removeItem("akho.noActiveWorkspace");
    } else {
      localStorage.removeItem("akho.activeWorkspace");
      localStorage.setItem("akho.noActiveWorkspace", "1");
    }
  }

  async function loadWorkspaces(): Promise<ProjectState> {
    const body = await api("/api/workspaces");
    const listed: ProjectInfo[] = body.workspaces ?? [];
    const current =
      listed.find((entry) => entry.id === activeId) ??
      listed[listed.length - 1];
    workspaces = current ? [current] : [];
    activeId = noActiveWorkspace ? null : (current?.id ?? null);
    noActiveWorkspace = !activeId;
    persistWorkspaceSelection();
    if (current && activeId) rememberRecent(current);
    if (!chatFrameReloaded) {
      chatFrameReloaded = true;
      reloadChatFrame(activeId);
    }
    connectSocket();
    installSshBridge();
    return state();
  }

  async function replaceFolder(path: string): Promise<ProjectInfo> {
    const body = await api("/api/workspaces", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
    const entry = body.workspace as ProjectInfo;
    workspaces = [entry];
    rememberRecent(entry);
    await host.activate(entry.id);
    return entry;
  }

  function installSshBridge() {
    const frame = document.getElementById(
      "chat-frame",
    ) as HTMLIFrameElement | null;
    if (!frame) return;
    const list = async () => {
      const hosts = await host.sshHosts();
      const seen = new Set<string>();
      return hosts
        .filter((entry: any) => {
          const key = String(entry.host ?? "").toLowerCase();
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((entry: any) => {
          const label =
            entry.displayName ??
            entry.label ??
            modelDisplayName({ id: entry.host, title: entry.host });
          knownSshMachines.set(String(entry.host).toLowerCase(), entry);
          knownSshMachines.set(String(label).toLowerCase(), entry);
          const modelIds = entry.connected ? [...entry.models] : [];
          return {
            id: entry.host,
            label,
            detail: entry.connected
              ? `Connected · ${modelIds.length} models`
              : entry.error || "Disconnected · 0 models",
            state: entry.connected
              ? "connected"
              : entry.state === "offline"
                ? "offline"
                : entry.state
                  ? "failed"
                  : "disconnected",
            connected: Boolean(entry.connected),
            provider: entry.provider ?? "llamarack",
            source: entry.source,
            approvalUrl: entry.approvalUrl,
            modelIds,
            models: modelDisplayNames(
              modelIds.map((name: string) => ({
                ...entry.modelInfo?.[name],
                id: name,
                device: label,
              })),
            ),
          };
        });
    };
    const setConnected = async (id: string, connected: boolean) => {
      const wanted = String(id ?? "").trim();
      if (!wanted) throw new Error("unknown SSH device: empty id");
      const machine = knownSshMachines.get(wanted.toLowerCase());
      const hostName = String(machine?.host ?? wanted);
      const label = machine?.displayName ?? machine?.label ?? hostName;
      if (connected) {
        const result = await host.saveProvider({
          title: label,
          ssh: {
            mode: "managed",
            host: hostName,
            user: machine?.user,
            sshPort: machine?.sshPort,
            provider: machine?.provider ?? "llamarack",
            remotePort: machine?.remotePort ?? 8888,
            autoConnect: false,
          },
        });
        if (
          result.warning &&
          !result.warning.startsWith("SSH tunnel connected")
        ) {
          throw new Error(result.warning);
        }
      } else {
        await host.connectSsh(hostName, true, {
          user: machine?.user,
          sshPort: machine?.sshPort,
          provider: machine?.provider,
          remotePort: machine?.remotePort,
        });
        const info = await host.settings();
        for (const provider of info.providers) {
          if (
            provider.origin === "ssh" &&
            provider.originName === hostName
          ) {
            await host.removeProvider(provider.id);
          }
        }
      }
      const rows = await list();
      const row = rows.find(
        (entry: any) =>
          String(entry.id).toLowerCase() === hostName.toLowerCase() ||
          String(entry.label).toLowerCase() === String(label).toLowerCase(),
      );
      if (connected && !row?.connected)
        throw new Error(
          `SSH connect to ${label} did not connect: status still disconnected${row?.detail ? ` (${row.detail})` : ""}. Check the machine is on and reachable, then click Connect again.`,
        );
      if (connected && !row?.modelIds.length)
        throw new Error(
          `SSH connected to ${label} but no models were discovered. Check the remote model server, then click Connect again.`,
        );
      if (!connected && row?.connected)
        throw new Error(
          `SSH disconnect from ${label} did not disconnect: status still connected. Click Disconnect again.`,
        );
      return rows;
    };
    const bridge = { list, setConnected };
    const install = () => {
      try {
        const win = frame.contentWindow as any;
        if (!win) throw new Error("chat frame has no window yet");
        win.desktopSshMachines = bridge;
        if (win.desktopSshMachines !== bridge)
          throw new Error("bridge assignment did not stick");
        delete frame.dataset.sshBridgeError;
        win.postMessage?.(
          { type: "akho/sshMachinesReady" },
          location.origin,
        );
      } catch (error) {
        frame.dataset.sshBridgeError =
          error instanceof Error ? error.message : String(error);
        console.error(
          "SSH bridge install failed:",
          frame.dataset.sshBridgeError,
        );
      }
    };
    if (sshBridgeFrame !== frame) {
      sshBridgeFrame = frame;
      frame.addEventListener("load", install);
    }
    if (!sshBridgeListening) {
      sshBridgeListening = true;
      window.addEventListener("message", async (event: MessageEvent) => {
        if (event.origin !== location.origin) return;
        const data = event.data;
        if (data?.type !== "akho/sshMachines") return;
        if (
          event.source &&
          frame.contentWindow &&
          event.source !== frame.contentWindow
        )
          return;
        const reply = (payload: Record<string, unknown>) => {
          try {
            frame.contentWindow?.postMessage(
              {
                type: "akho/sshMachinesResult",
                requestId: data.requestId,
                ...payload,
              },
              location.origin,
            );
          } catch {}
        };
        try {
          const rows =
            data.action === "list"
              ? await list()
              : data.action === "setConnected"
                ? await setConnected(
                    String(data.id ?? ""),
                    Boolean(data.connected),
                  )
                : (() => {
                    throw new Error(
                      `unknown SSH bridge action ${String(data.action)}`,
                    );
                  })();
          reply({ ok: true, rows });
        } catch (error) {
          reply({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      });
    }
    install();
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
  function capabilities(refresh = false): Promise<any> {
    if (refresh) capsPromise = undefined;
    capsPromise ??= api("/api/capabilities", {}, false, 10000).catch(
      () => null,
    );
    return capsPromise;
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
      return {
        path: workspace.displayPath ?? workspace.hostPath ?? workspace.path,
        name: workspace.name,
        branch: "",
      };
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
    layout(_bounds: { x: number; y: number; width: number; height: number }) {
      const frame = document.getElementById(
        "chat-frame",
      ) as HTMLIFrameElement | null;
      const settings = document.getElementById("settings-main");
      if (!frame) return;
      if (settings?.dataset.tab) {
        if (frame.parentElement !== settings) {
          const tab = settings.dataset.tab;
          frame.addEventListener(
            "load",
            () => {
              for (const delay of [0, 300, 1000]) {
                setTimeout(() => {
                  frame.contentWindow?.postMessage(
                    {
                      type: "akho/chat",
                      messageType: "navigateTo",
                      data: { path: `/config?tab=${tab}` },
                    },
                    location.origin,
                  );
                }, delay);
              }
            },
            { once: true },
          );
          settings.append(frame);
        }
        Object.assign(frame.style, {
          position: "absolute",
          inset: "0",
          width: "100%",
          height: "100%",
          zIndex: "1",
          visibility: "",
        });
      } else {
        const slot = document.getElementById("chat-slot");
        if (slot && frame.parentElement !== slot) slot.append(frame);
        frame.removeAttribute("style");
      }
    },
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
    },
    settleDiff(accept, settle) {
      sendEnvelope("desktop/settleReview", { accept, ...settle });
    },
    reviewDiff(review) {
      sendEnvelope("editTx/review", review);
    },
    projects: loadWorkspaces,
    async activate(id) {
      if (id && !workspaces.some((entry) => entry.id === id)) {
        await loadWorkspaces();
      }
      if (id && !workspaces.some((entry) => entry.id === id)) return;
      const changed = activeId !== id;
      activeId = id;
      noActiveWorkspace = !id;
      persistWorkspaceSelection();
      if (id) {
        connectSocket();
        if (changed) reloadChatFrame(id);
      }
      notifyProjects();
    },
    async closeProject(id) {
      if (activeId !== id && !workspaces.some((entry) => entry.id === id)) {
        return;
      }
      await api("/api/workspaces", { method: "DELETE" });
      workspaces = [];
      activeId = null;
      noActiveWorkspace = true;
      persistWorkspaceSelection();
      socket?.close();
      socket = undefined;
      socketWorkspace = "";
      reloadChatFrame(null);
      notifyProjects();
    },
    async browseFolders(path = "") {
      return api(`/api/folders?path=${encodeURIComponent(path)}`);
    },
    openFolderPath: replaceFolder,
    async sshHosts() {
      const body = await api("/api/ssh/status", {}, false, 10000);
      return (body.hosts ?? []).map((entry: any) => {
        const normalized = normalizeModels(entry.models, {
          device: entry.displayName ?? entry.label ?? entry.host,
        });
        const displayName =
          entry.displayName ??
          entry.label ??
          (isPlaceholderModelAlias(entry.host)
            ? modelDisplayName({ id: entry.host, title: entry.host })
            : undefined);
        return {
          ...entry,
          models: normalized.models,
          ...(displayName ? { displayName } : {}),
          ...(normalized.modelInfo
            ? { modelInfo: normalized.modelInfo }
            : {}),
        };
      });
    },
    async connectSsh(host, disconnect = false, machine) {
      const response = await fetchWithTimeout(
        `${backendUrl}/api/ssh/connect`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ host, disconnect, ...machine }),
        },
        120000,
        "SSH connect",
      );
      const body = await response.json().catch(() => ({}));
      // Structured expected outcomes (offline, approval) return as a
      // result the UI shows in place, never as a console HTTP error.
      if (!response.ok && !body?.approvalUrl && !body?.state) {
        throw new Error(
          body?.error ?? `SSH connect failed (${response.status})`,
        );
      }
      return body;
    },
    async openFolder() {
      const path = window.prompt(
        "Absolute folder path on the host, for example /home/you/project",
      );
      if (!path) return;
      await host.openFolderPath(path.trim());
    },
    openRecent: replaceFolder,
    async recent() {
      return recentFolders.map((entry) => ({ ...entry, exists: true }));
    },
    async forgetRecent(path) {
      recentFolders = recentFolders.filter((entry) => entry.path !== path);
      localStorage.setItem(
        "akho.recentFolders",
        JSON.stringify(recentFolders),
      );
    },
    async ollamaStatus(url) {
      const target = url?.trim() || storedOllamaUrl();
      if (!target) {
        return {
          url: "",
          models: null,
          error: "explicit legacy Ollama address required",
        } as any;
      }
      try {
        const result = await requestEnvelope("config/testCustomProvider", {
          apiBase: v1Base(target),
          provider: "ollama",
        });
        return {
          url: target,
          models: result?.ok
            ? normalizeModels(result.models ?? []).models
            : null,
        };
      } catch {
        return { url: target, models: null };
      }
    },
    async ollamaParallel(scope) {
      return parseOllamaParallelResult(
        await api(`/api/ollama/parallel?scope=${encodeURIComponent(scope)}`),
      );
    },
    async saveOllamaParallel(settings) {
      return parseOllamaParallelResult(
        await api("/api/ollama/parallel", {
          method: "POST",
          body: JSON.stringify(ollamaParallelSaveRequest(settings)),
        }),
      );
    },
    async settings() {
      const [entries, local]: [
        CustomProviderModel[],
        LocalInferenceInfo | undefined,
      ] = await Promise.all([
          requestEnvelope("config/listCustomProviderModels", undefined),
          localInference(),
        ]);
      const all = entries ?? [];
      const legacy = all.find((entry) => entry.provider === "ollama");
      const canonical = local
        ? all.filter((entry) => isCanonicalLocal(entry, local))
        : [];
      const legacyLocal = local
        ? all.filter((entry) => isLegacyLocal(entry, local))
        : [];
      const localCandidates = [...canonical, ...legacyLocal];
      const keepLocal =
        canonical.find((entry) => entry.model === "AUTODETECT") ??
        canonical.find((entry) => local?.models?.includes(entry.model)) ??
        canonical[0] ??
        legacyLocal.find((entry) => local?.models?.includes(entry.model)) ??
        legacyLocal[0];
      const duplicateLocal = localCandidates.filter(
        (entry) =>
          entry !== keepLocal &&
          keepLocal &&
          (entry.model === keepLocal.model ||
            entry.model === "AUTODETECT" ||
            keepLocal.model === "AUTODETECT" ||
            (canonical.length > 0 && legacyLocal.includes(entry))),
      );
      return {
        ollamaUrl:
          storedOllamaUrl() ||
          (legacy?.apiBase?.replace(/\/v1\/?$/, "") ?? ""),
        ...(local ? { localInference: local } : {}),
        configPath: "akho-backend server-side config",
        canStoreKeys: true,
        ...(duplicateLocal.length
          ? {
              duplicateLocalProviderIds: duplicateLocal.map((entry) =>
                providerId(entry),
              ),
            }
          : {}),
        providers: all
          .filter((entry) => !duplicateLocal.includes(entry))
          .map((entry) => {
            const isLocal = Boolean(local && entry === keepLocal);
            const localModelId = isLocal
              ? entry.model === "AUTODETECT"
                ? local?.models?.[0]
                : entry.model
              : undefined;
            const localInfo = localModelId
              ? local?.modelInfo?.[localModelId]
              : undefined;
            const identity = normalizeModelIdentity(entry, {
              id: entry.model,
              device:
                entry.originName ?? endpointDevice(entry.apiBase, isLocal),
              apiBase:
                isLocal && local && !isCanonicalLocal(entry, local)
                  ? local.apiBase
                  : entry.apiBase,
            });
            if (isLocal && localInfo) {
              identity.id = localModelId ?? identity.id;
              identity.displayName ??= localInfo.displayName;
              identity.contextLength ??= localInfo.contextLength;
              identity.slot ??= localInfo.slot;
              identity.replica ??= localInfo.replica;
              identity.parallel ??= localInfo.parallel;
              identity.accelerator ??= localInfo.accelerator;
              identity.device = "This PC";
            }
            if (!identity.contextLength)
              identity.contextLength =
                entry.modelOverrides?.[entry.model]?.contextLength;
            if (!identity.contextLength) delete identity.contextLength;
            const legacyLabel =
              isPlaceholderModelAlias(entry.name) ||
              /\bfleet[-_ ]?[a-z0-9]+\b/i.test(entry.name) ||
              isPlaceholderModelAlias(entry.model) ||
              Boolean(humanizeModelSlug(entry.name)) ||
              Boolean(humanizeModelSlug(entry.model));
            const detailed =
              identity.displayName ||
              identity.contextLength ||
              identity.slot !== undefined ||
              identity.replica !== undefined ||
              identity.accelerator ||
              legacyLabel;
            return {
              id: providerId(entry),
              provider: isLocal
                ? local!.provider
                : (entry.provider ?? "openai"),
              title:
                isLocal && genericLocalTitle(entry.name)
                  ? localProviderLabel(local!)
                  : legacyLabel
                    ? modelDisplayName({
                        ...identity,
                        apiBase:
                          entry.origin === "ssh"
                            ? undefined
                            : identity.apiBase,
                      })
                    : entry.name,
              models: entry.model === "AUTODETECT" ? [] : [entry.model],
              modelOverrides: entry.modelOverrides,
              apiBase:
                isLocal && !isCanonicalLocal(entry, local!)
                  ? local!.apiBase
                  : entry.apiBase,
              hasKey:
                Boolean(entry.hasKey) || (isLocal && Boolean(local?.hasKey)),
              local: isLocal,
              origin: entry.origin,
              originName: entry.originName,
              ...(detailed ? { modelInfo: identity } : {}),
            };
          }),
      };
    },
    async toggleTheme() {
      document.body.classList.toggle("light");
    },
    async setOllama(url) {
      if (!URL.canParse(url.trim())) {
        throw new Error("Ollama URL must be a valid http(s) URL");
      }
      const parsed = new URL(url.trim());
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("Ollama URL must be http(s)");
      }
      localStorage.setItem("akho.ollamaUrl", url.trim().replace(/\/+$/, ""));
    },
    async saveProvider(input: any) {
      if (input?.ssh) {
        const ssh = input.ssh;
        const hostName = String(ssh.host ?? "").trim();
        const provider = String(
          ssh.provider ?? input.provider ?? "llamarack",
        ).toLowerCase();
        const result = await host.connectSsh(hostName, false, {
          user: ssh.user ? String(ssh.user) : undefined,
          sshPort: ssh.sshPort ? Number(ssh.sshPort) : undefined,
          provider,
          remotePort: ssh.remotePort
            ? Number(ssh.remotePort)
            : provider === "ollama"
              ? 11434
              : provider === "llama.cpp"
                ? 8080
                : 8888,
          save: true,
        });
        const deviceLabel = modelDisplayName({
          id: hostName,
          title: String(input.title ?? hostName).trim() || hostName,
          device: hostName,
        });
        if (result.approvalUrl) {
          return {
            hasKey: false,
            persisted: true,
            warning: `Tailscale check approval needed: ${result.approvalUrl} Approve it, then click Connect for ${deviceLabel}.`,
          };
        }
        if (!result.connected || !(result.inferenceUrl || result.ollamaUrl)) {
          return {
            hasKey: false,
            persisted: true,
            warning:
              scrubPlaceholderAliases(
                result.error ??
                  result.message ??
                  `SSH connect to ${deviceLabel} failed`,
              ),
          };
        }
        const resultProvider = String(result.provider ?? provider);
        const apiBase =
          resultProvider === "ollama"
            ? String(result.ollamaUrl ?? result.inferenceUrl).replace(
                /\/+$/,
                "",
              )
            : String(result.inferenceUrl).replace(/\/?$/, "/");
        const existing: CustomProviderModel[] =
          (await requestEnvelope(
            "config/listCustomProviderModels",
            undefined,
          ).catch(() => [])) ?? [];
        let discovered = normalizeModels(result.models, {
          device: deviceLabel,
        });
        if (!discovered.models.length) {
          const probe = await requestEnvelope("config/testCustomProvider", {
            apiBase,
            provider: resultProvider,
          }).catch(() => null);
          if (probe?.ok)
            discovered = normalizeModels(probe.models, {
              device: deviceLabel,
            });
        }
        if (!discovered.models.length) {
          return {
            hasKey: false,
            persisted: true,
            warning: `SSH connected to ${deviceLabel} but no models were discovered from the model server. Check the remote model server, then click Connect again.`,
          };
        }
        const names = modelDisplayNames(discovered.identities);
        const claimed = new Set<CustomProviderModel>();
        for (const [index, identity] of discovered.identities.entries()) {
          const model = identity.id;
          const name = names[index];
          const sameEndpoint = (entry: CustomProviderModel) =>
            entry.apiBase.replace(/\/?$/, "/") ===
            apiBase.replace(/\/?$/, "/");
          const sameHost = (entry: CustomProviderModel) =>
            entry.originName === hostName ||
            (entry.origin === "ssh" && sameEndpoint(entry));
          const prior =
            existing.find(
              (entry) =>
                !claimed.has(entry) &&
                entry.model === model &&
                (sameEndpoint(entry) || sameHost(entry)),
            ) ??
            existing.find(
              (entry) =>
                !claimed.has(entry) &&
                sameHost(entry) &&
                (isPlaceholderModelAlias(entry.model) ||
                  isPlaceholderModelAlias(entry.name) ||
                  /\bfleet[-_ ]?[a-z0-9]+\b/i.test(entry.name)),
            );
          if (prior) claimed.add(prior);
          const legacyPrior =
            prior &&
            (prior.model !== model ||
              prior.name !== name ||
              prior.provider !== resultProvider ||
              prior.originName !== hostName ||
              !sameEndpoint(prior) ||
              isPlaceholderModelAlias(prior.name) ||
              /\bfleet[-_ ]?[a-z0-9]+\b/i.test(prior.name) ||
              Boolean(humanizeModelSlug(prior.name)));
          if (prior && !legacyPrior) continue;
          const payload = {
            name,
            apiBase,
            model,
            provider: resultProvider,
            origin: "ssh",
            originName: hostName,
            ...(identity.displayName ||
            identity.contextLength ||
            identity.slot !== undefined ||
            identity.replica !== undefined
              ? { modelInfo: identity }
              : {}),
          };
          const added = legacyPrior
            ? await requestEnvelope("config/updateCustomProviderModel", {
                original: {
                  name: prior.name,
                  model: prior.model,
                  apiBase: prior.apiBase,
                },
                ...payload,
              })
            : await requestEnvelope("config/addCustomProviderModel", payload);
          if (
            added?.error ||
            added?.added === false ||
            added?.updated === false
          ) {
            throw new Error(
              added.error ?? `backend refused SSH model ${name}`,
            );
          }
        }
        for (const entry of existing) {
          if (claimed.has(entry)) continue;
          const staleSsh =
            entry.origin === "ssh" &&
            (entry.originName === hostName ||
              entry.apiBase.replace(/\/?$/, "/") ===
                apiBase.replace(/\/?$/, "/"));
          if (!staleSsh) continue;
          const removed = await requestEnvelope(
            "config/removeCustomProviderModel",
            {
              name: entry.name,
              model: entry.model,
              apiBase: entry.apiBase,
            },
          );
          if (removed?.error) throw new Error(removed.error);
        }
        return {
          hasKey: false,
          persisted: true,
          warning: `SSH tunnel connected, ${discovered.models.length} models discovered live from ${deviceLabel}.`,
        };
      }
      let provider = String(input?.provider ?? "openai").toLowerCase();
      let models = normalizeModels(input?.models ?? []).models;
      let apiBase = String(input?.apiBase ?? "")
        .trim()
        .replace(/\/+$/, "");
      let local =
        provider === "llamarack"
          ? await localInference(!apiBase || isOldLocalDefault(apiBase))
          : undefined;
      if (
        ["openai", "openai-compatible", "local-openai"].includes(provider) &&
        isOldLocalDefault(apiBase)
      ) {
        const candidate = await localInference(true);
        const title = String(input?.title ?? "").trim();
        if (
          candidate &&
          (genericLocalTitle(title) ||
            models.some((model) => candidate.models?.includes(model)))
        ) {
          provider = candidate.provider;
          local = candidate;
          apiBase = "";
        }
      }
      const discover =
        !models.length && (provider === "llamarack" || provider === "ollama");
      if (discover) models = ["AUTODETECT"];
      if (
        provider === "llamarack" &&
        (!apiBase || isOldLocalDefault(apiBase))
      ) {
        if (local) {
          apiBase = local.apiBase;
        } else if (!apiBase) {
          throw new Error(
            "provider not saved: backend local inference endpoint is not " +
              "available; enter a backend-reachable LlamaRack / llama.cpp " +
              "endpoint or configure backend localInference in " +
              "/api/capabilities",
          );
        }
      }
      if (!apiBase) {
        throw new Error(
          "provider not saved: akho-backend custom providers require " +
            "an API base URL",
        );
      }
      if (provider === "ollama" || provider === "llamarack") {
        apiBase = v1Base(apiBase);
      }
      if (!models.length) {
        throw new Error("provider not saved: add at least one model name");
      }
      if (provider === "ollama") {
        await host.setOllama(apiBase.replace(/\/v1$/, ""));
      }
      const effectiveLocal =
        local && apiBase === local.apiBase ? local : undefined;
      const rawName = String(input?.title ?? "Custom provider").trim();
      const named =
        isPlaceholderModelAlias(rawName) ||
        /\bfleet[-_ ]?[a-z0-9]+\b/i.test(rawName) ||
        models.some(isPlaceholderModelAlias)
          ? modelDisplayName({
              ...(input?.modelInfo ?? {}),
              id: models[0],
              title: rawName,
              device:
                input?.modelInfo?.device ??
                endpointDevice(apiBase, Boolean(effectiveLocal)),
              apiBase,
            })
          : rawName;
      const name =
        effectiveLocal && genericLocalTitle(named)
          ? localProviderLabel(effectiveLocal)
          : named;
      let original = input?.id ? parseProviderId(input.id) : undefined;
      let duplicateLocalEntries: CustomProviderModel[] = [];
      if (provider === "llamarack" && effectiveLocal) {
        const existing: CustomProviderModel[] =
          (await requestEnvelope(
            "config/listCustomProviderModels",
            undefined,
          ).catch(() => [])) ?? [];
        const candidates = (Array.isArray(existing) ? existing : []).filter(
          (entry) =>
            isCanonicalLocal(entry, effectiveLocal) ||
            isLegacyLocal(entry, effectiveLocal),
        );
        if (!original) {
          original =
            candidates.find((entry) =>
              isCanonicalLocal(entry, effectiveLocal),
            ) ?? candidates[0];
        }
        duplicateLocalEntries = candidates.filter(
          (entry) =>
            (!original ||
              entry.name !== original.name ||
              entry.model !== original.model ||
              entry.apiBase !== original.apiBase) &&
            (models[0] === "AUTODETECT" ||
              entry.model === models[0] ||
              entry.model === "AUTODETECT" ||
              isLegacyLocal(entry, effectiveLocal)),
        );
      }
      let secretName: string | undefined;
      let secretRef: string | undefined;
      if (input?.apiKey) {
        const slug =
          name
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "")
            .slice(0, 40) || "PROVIDER";
        let hash = 0x811c9dc5;
        for (let i = 0; i < apiBase.length; i++) {
          hash ^= apiBase.charCodeAt(i);
          hash = Math.imul(hash, 0x01000193) >>> 0;
        }
        secretName = `CUSTOM_${slug}_${hash.toString(16).toUpperCase().padStart(8, "0").slice(0, 6)}_API_KEY`;
        secretRef = `\${{ secrets.${secretName} }}`;
        await api("/api/secrets", {
          method: "POST",
          body: JSON.stringify({ name: secretName, value: input.apiKey }),
        });
      } else if (effectiveLocal?.secretRef) {
        secretName = effectiveLocal.secretName;
        secretRef = effectiveLocal.secretRef;
      }
      if (discover) {
        const probe = await requestEnvelope("config/testCustomProvider", {
          apiBase,
          provider,
          ...(secretName ? { secretName } : {}),
          ...(secretRef ? { secretRef } : {}),
        }).catch((error: any) => ({
          ok: false,
          error: { message: String(error?.message ?? error) },
        }));
        if (!probe?.ok) {
          throw new Error(
            `Could not reach provider at ${apiBase}: ` +
              `${probe?.error?.message ?? probe?.error ?? "discovery failed"}. ` +
              "The endpoint must be reachable from akho-backend.",
          );
        }
      }
      const modelOverrides =
        input?.modelOverrides && Object.keys(input.modelOverrides).length
          ? input.modelOverrides
          : undefined;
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
                provider,
                apiBase,
                model,
                ...(modelOverrides ? { modelOverrides } : {}),
                ...(input?.modelInfo ? { modelInfo: input.modelInfo } : {}),
                ...(secretName ? { secretName, secretRef } : {}),
                clearKey: Boolean(input?.clearKey) || undefined,
              })
            : await requestEnvelope("config/addCustomProviderModel", {
                name,
                provider,
                apiBase,
                model,
                ...(modelOverrides ? { modelOverrides } : {}),
                ...(input?.modelInfo ? { modelInfo: input.modelInfo } : {}),
                ...(secretName ? { secretName, secretRef } : {}),
              });
        if (
          result?.error ||
          result?.added === false ||
          result?.updated === false
        ) {
          throw new Error(result.error ?? "backend refused the provider");
        }
      }
      for (const entry of duplicateLocalEntries) {
        const removed = await requestEnvelope(
          "config/removeCustomProviderModel",
          {
            name: entry.name,
            model: entry.model,
            apiBase: entry.apiBase,
          },
        );
        if (removed?.error) throw new Error(removed.error);
      }
      return {
        hasKey: Boolean(secretName || effectiveLocal?.hasKey),
        persisted: true,
        ...(discover
          ? {
              warning: `Connected. Models will be discovered from ${apiBase} (AUTODETECT).`,
            }
          : {}),
      };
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
      const local = await localInference();
      const isLocal = Boolean(
        local &&
          entry.apiBase &&
          (v1Base(entry.apiBase) === local.apiBase ||
            isLegacyLocal(entry as CustomProviderModel, local)),
      );
      const result = await requestEnvelope("config/testCustomProvider", {
        apiBase: isLocal && local ? local.apiBase : entry.apiBase,
        ...(isLocal && local
          ? {
              provider: local.provider,
              ...(local.secretName ? { secretName: local.secretName } : {}),
              ...(local.secretRef ? { secretRef: local.secretRef } : {}),
            }
          : {}),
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
    async setSshConnected(id, connected) {
      const result = await host.connectSsh(id, !connected);
      if (connected && !result.connected) {
        throw new Error(
          result.error ?? result.message ?? `SSH connect to ${id} failed`,
        );
      }
    },
    onSshStatus(handler) {
      handlers.sshStatus.push(handler);
    },
    async readLogs() {
      const body = await api("/api/logs").catch(() => null);
      return body?.logs || "No backend log entries yet.";
    },
    async toolsStatus() {
      return api("/api/tools-status");
    },
    async copyLogs() {
      await navigator.clipboard?.writeText(await host.readLogs());
      return { ok: true };
    },
    async saveLogs() {
      const text = await host.readLogs();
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
    async terminalCreate(cols, rows) {
      let id: string;
      try {
        id = await workspaceId();
      } catch {
        id = (await replaceFolder("")).id;
      }
      return api(`/api/workspaces/${id}/terminal`, {
        method: "POST",
        body: JSON.stringify({ cols, rows }),
      });
    },
    async terminalInput(id, data) {
      await api(`/api/workspaces/${await workspaceId()}/terminal/${id}/input`, {
        method: "POST",
        body: JSON.stringify({ data }),
      });
    },
    async terminalOutput(id, offset) {
      return api(
        `/api/workspaces/${await workspaceId()}/terminal/${id}/output?offset=${offset}`,
      );
    },
    async terminalResize(id, cols, rows) {
      await api(
        `/api/workspaces/${await workspaceId()}/terminal/${id}/resize`,
        {
          method: "POST",
          body: JSON.stringify({ cols, rows }),
        },
      );
    },
    async terminalKill(id) {
      await api(`/api/workspaces/${await workspaceId()}/terminal/${id}/kill`, {
        method: "POST",
        body: "{}",
      }).catch(() => undefined);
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
          handlers.planState.forEach((h) => h(msg.data));
      });
    },
    onPlanState(handler) {
      handlers.planState.push(handler);
    },
    popupMenu() {},
  };
  installSshBridge();
  return host;
}
