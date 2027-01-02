import {
  humanizeModelSlug,
  isPlaceholderModelAlias,
  modelDisplayName,
  modelDisplayNames,
  normalizeModelIdentity,
  scrubPlaceholderAliases,
  type ModelIdentity,
} from "../features/editor/modelLocation.ts";
import {
  ollamaParallelSaveRequest,
  parseOllamaParallelResult,
} from "../features/settings/ollamaParallelSettings.ts";
import type { HostContext } from "./context.ts";
import type { HostApi, LocalInferenceInfo, ProviderInfo } from "./types.ts";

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

export function normalizeModels(raw: unknown, fallback: ModelIdentity = {}) {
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

export function v1Base(url: string): string {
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

export function createProvidersModule(
  ctx: HostContext,
): Pick<
  HostApi,
  | "ollamaStatus"
  | "ollamaParallel"
  | "saveOllamaParallel"
  | "settings"
  | "toggleTheme"
  | "setOllama"
  | "saveProvider"
  | "removeProvider"
  | "testProvider"
> {
  return {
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
      const result = await ctx.socket.request("config/testCustomProvider", {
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
      await ctx.api(`/api/ollama/parallel?scope=${encodeURIComponent(scope)}`),
    );
  },
  async saveOllamaParallel(settings) {
    return parseOllamaParallelResult(
      await ctx.api("/api/ollama/parallel", {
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
        ctx.socket.request("config/listCustomProviderModels", undefined),
        ctx.workspace.localInference(),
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
      const result = await ctx.host().connectSsh(hostName, false, {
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
        (await ctx.socket.request(
          "config/listCustomProviderModels",
          undefined,
        ).catch(() => [])) ?? [];
      let discovered = normalizeModels(result.models, {
        device: deviceLabel,
      });
      if (!discovered.models.length) {
        const probe = await ctx.socket.request("config/testCustomProvider", {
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
          ? await ctx.socket.request("config/updateCustomProviderModel", {
              original: {
                name: prior.name,
                model: prior.model,
                apiBase: prior.apiBase,
              },
              ...payload,
            })
          : await ctx.socket.request("config/addCustomProviderModel", payload);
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
        const removed = await ctx.socket.request(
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
        ? await ctx.workspace.localInference(!apiBase || isOldLocalDefault(apiBase))
        : undefined;
    if (
      ["openai", "openai-compatible", "local-openai"].includes(provider) &&
      isOldLocalDefault(apiBase)
    ) {
      const candidate = await ctx.workspace.localInference(true);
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
      await ctx.host().setOllama(apiBase.replace(/\/v1$/, ""));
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
        (await ctx.socket.request(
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
      await ctx.api("/api/secrets", {
        method: "POST",
        body: JSON.stringify({ name: secretName, value: input.apiKey }),
      });
    } else if (effectiveLocal?.secretRef) {
      secretName = effectiveLocal.secretName;
      secretRef = effectiveLocal.secretRef;
    }
    if (discover) {
      const probe = await ctx.socket.request("config/testCustomProvider", {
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
          ? await ctx.socket.request("config/updateCustomProviderModel", {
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
          : await ctx.socket.request("config/addCustomProviderModel", {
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
      const removed = await ctx.socket.request(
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
    const result = await ctx.socket.request("config/removeCustomProviderModel", {
      name: entry.name,
      model: entry.model,
      apiBase: entry.apiBase,
    });
    if (result?.error) throw new Error(result.error);
    return { removed: Boolean(result?.removed), hasKey: false as const };
  },
  async testProvider(id) {
    const entry = parseProviderId(id);
    const local = await ctx.workspace.localInference();
    const isLocal = Boolean(
      local &&
        entry.apiBase &&
        (v1Base(entry.apiBase) === local.apiBase ||
          isLegacyLocal(entry as CustomProviderModel, local)),
    );
    const result = await ctx.socket.request("config/testCustomProvider", {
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
  };
}
