export interface OllamaParallelSettings {
  scope: string;
  parallelSlots: number;
  maxLoadedModels: number;
  contextWarningTokens: number;
}

export interface OllamaParallelHealth {
  ok: boolean;
  models: string[];
  loaded: string[];
}

export interface OllamaParallelResult {
  scope: string;
  settings: OllamaParallelSettings;
  health?: OllamaParallelHealth;
  warning?: string;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`invalid Ollama parallel ${label} response`);
  }
  return value as Record<string, unknown>;
}

function integer(value: unknown, label: string, min: number, max: number): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    throw new Error(`invalid Ollama parallel ${label}`);
  }
  return value as number;
}

function strings(value: unknown, label: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`invalid Ollama parallel ${label}`);
  }
  return value;
}

export function validateOllamaParallelSettings(value: unknown): OllamaParallelSettings {
  const settings = record(value, "settings");
  const scope = typeof settings.scope === "string" ? settings.scope.trim() : "";
  if (!scope || scope.length > 128) throw new Error("invalid Ollama parallel scope");
  return {
    scope,
    parallelSlots: integer(settings.parallelSlots, "parallelSlots", 1, 16),
    maxLoadedModels: integer(settings.maxLoadedModels, "maxLoadedModels", 1, 8),
    contextWarningTokens: integer(settings.contextWarningTokens, "contextWarningTokens", 0, 1048576),
  };
}

export function parseOllamaParallelResult(value: unknown): OllamaParallelResult {
  const result = record(value, "result");
  const settings = validateOllamaParallelSettings({
    ...(record(result.settings, "settings")),
    scope: result.scope,
  });
  let health: OllamaParallelHealth | undefined;
  if (result.health !== undefined && result.health !== null) {
    const raw = record(result.health, "health");
    if (typeof raw.ok !== "boolean") throw new Error("invalid Ollama parallel health");
    health = { ok: raw.ok, models: strings(raw.models, "models"), loaded: strings(raw.loaded, "loaded") };
  }
  if (result.warning !== undefined && typeof result.warning !== "string") {
    throw new Error("invalid Ollama parallel warning");
  }
  return { scope: settings.scope, settings, health, warning: result.warning as string | undefined };
}

export function ollamaParallelSaveRequest(settings: OllamaParallelSettings) {
  return { ...validateOllamaParallelSettings(settings), restart: false as const };
}

export function ollamaParallelLoadStatus(result: OllamaParallelResult): string {
  const health = result.health?.ok ? "healthy" : "offline";
  return `${result.scope}: ${health}, ${result.health?.models.length ?? 0} models, ${result.health?.loaded.length ?? 0} loaded.${result.warning ? ` ${result.warning}` : ""}`;
}

export function ollamaParallelSaveStatus(result: OllamaParallelResult): string {
  const state = result.health?.ok ? "Ollama was not restarted." : "Ollama is offline and was not restarted.";
  return `Saved. ${state} Restart Ollama manually to apply server slots.${result.warning ? ` ${result.warning}` : ""}`;
}

export class OllamaParallelLoadGate {
  private sequence = 0;
  begin(scope: string): number {
    void scope;
    return ++this.sequence;
  }
  current(token: number, requestedScope: string, currentScope: string, dirty: boolean): boolean {
    return token === this.sequence && requestedScope === currentScope && !dirty;
  }
}

export function sameOllamaParallelSettings(
  a: OllamaParallelSettings,
  b: OllamaParallelSettings,
): boolean {
  return a.scope === b.scope &&
    a.parallelSlots === b.parallelSlots &&
    a.maxLoadedModels === b.maxLoadedModels &&
    a.contextWarningTokens === b.contextWarningTokens;
}

export function ollamaParallelResultMatches(
  result: OllamaParallelResult,
  scope: string,
): boolean {
  return result.scope === scope && result.settings.scope === scope;
}

export function ollamaParallelErrorStatus(
  action: "load" | "save",
  scope: string,
  error: unknown,
): string {
  const detail = String((error as Error)?.message ?? error)
    .replace(/^(Error:\s*)+/, "")
    .trim() || "unknown error";
  const restart = action === "save" ? " Ollama was not restarted." : "";
  return `Could not ${action} Ollama parallel settings for ${scope}: ${detail}.${restart}`;
}

export class OllamaParallelSaveGate {
  private sequence = 0;
  private active: { token: number; settings: OllamaParallelSettings } | null = null;
  begin(settings: OllamaParallelSettings): number | null {
    if (this.active) return null;
    const token = ++this.sequence;
    this.active = { token, settings: { ...settings } };
    return token;
  }
  get saving(): boolean {
    return this.active !== null;
  }
  finish(token: number, current: OllamaParallelSettings): boolean {
    if (!this.active || this.active.token !== token) return false;
    const unchanged = sameOllamaParallelSettings(this.active.settings, current);
    this.active = null;
    return unchanged;
  }
}
