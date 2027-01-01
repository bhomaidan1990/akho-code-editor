/**
 * Sidebar model-location classification for the editor workbench.
 * Unlike the chat picker heuristic, the sidebar knows the configured
 * SSH connections, so proven SSH tunnels are labelled exactly; LAN /
 * tailnet endpoints are "remote", not cloud. Keep the host rules in
 * sync with frontend/chat modelLocation.ts.
 */

export type SidebarModelKind = "local" | "ssh" | "remote" | "cloud";

export interface SidebarModelLocation {
  kind: SidebarModelKind;
  /** Group heading, e.g. "Local · port 11434", "Remote · ai-pc". */
  where: string;
  /** Per-row badge text. */
  badge: string;
}

export interface SshProviderRef {
  title: string;
  apiBase?: string;
  ssh?: unknown;
}

/** Providers that are local servers unless apiBase points elsewhere. */
const LOCAL_PROVIDERS = new Set([
  "llamarack",
  "ollama",
  "lmstudio",
  "llama.cpp",
  "llamafile",
  "lemonade",
  "vllm",
  "transformers.js",
]);

function parseIpv4(host: string): number[] | undefined {
  const parts = host.split(".");
  if (parts.length !== 4) return undefined;
  const octets = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return octets.every((o) => o >= 0 && o <= 255) ? octets : undefined;
}

function isLoopbackHost(host: string): boolean {
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "host.docker.internal" || host === "host.containers.internal") return true;
  if (host === "::1" || host === "[::1]" || host === "0.0.0.0") return true;
  const ipv4 = parseIpv4(host);
  return ipv4 !== undefined && ipv4[0] === 127;
}

/** LAN / tailnet / link-local: another machine, not a public cloud API. */
function isPrivateHost(host: string): boolean {
  if (
    host.endsWith(".local") ||
    host.endsWith(".lan") ||
    host.endsWith(".home") ||
    host.endsWith(".internal") ||
    host.endsWith(".intranet") ||
    host.endsWith(".ts.net")
  ) {
    return true;
  }
  if (!host.includes(".") && !host.includes(":")) return true;
  if (host.startsWith("fe80:") || /^f[cd][0-9a-f]{2}:/.test(host)) {
    return true;
  }
  const ipv4 = parseIpv4(host);
  if (!ipv4) return false;
  const [a, b] = ipv4;
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254)
  );
}

export function formatEndpointDisplay(apiBase: string | undefined): string {
  const trimmed = (apiBase ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    return `${url.host}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return trimmed;
  }
}

export function dedupeLocalTitle(title: string, providerLabel: string): string {
  const clean = cleanLabel(title);
  return !clean || /^local(?:[- ]openai)?$/i.test(clean) ? providerLabel : clean;
}

export function sidebarModelLocation(
  provider: string,
  apiBase: string | undefined,
  ollamaUrl: string,
  providerLabels: Record<string, string>,
  providers: SshProviderRef[] = [],
  origin?: string,
  originName?: string,
): SidebarModelLocation {
  const label = providerLabels[provider] ?? provider;
  if (origin === "ssh") {
    let port = "";
    try {
      port = new URL(apiBase || "").port;
    } catch {}
    return {
      kind: "ssh",
      where: `${cleanLabel(originName) || "SSH"}${port ? ` · :${port}` : ""}`,
      badge: "",
    };
  }
  let url: URL;
  try {
    url = new URL(apiBase || (provider === "ollama" ? ollamaUrl : ""));
  } catch {
    return LOCAL_PROVIDERS.has(provider)
      ? {
          kind: "local",
          where: label.trim().toLowerCase() === "local" ? "Local" : `Local · ${label}`,
          badge: "Local",
        }
      : {
          kind: "cloud",
          where: label.trim().toLowerCase() === "cloud" ? "Cloud" : `Cloud · ${label}`,
          badge: "Cloud",
        };
  }
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  const tunnel = providers.find((p) => p.ssh && p.apiBase === url.origin);
  if (tunnel) {
    return {
      kind: "ssh",
      where: `${cleanLabel(tunnel.title) || "SSH"} · :${port}`,
      badge: "",
    };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (isLoopbackHost(host)) {
    return { kind: "local", where: `Local · port ${port}`, badge: "Local" };
  }
  if (isPrivateHost(host) || LOCAL_PROVIDERS.has(provider)) {
    // A self-hosted server on the LAN/tailnet or at a public address is
    // remote, not a cloud API — the old classifier labelled every
    // non-Ollama remote endpoint "Cloud".
    return { kind: "remote", where: `Remote · ${url.host}`, badge: "Remote" };
  }
  return { kind: "cloud", where: `Cloud · ${label}`, badge: "Cloud" };
}

export interface ModelIdentity {
  id?: string;
  title?: string;
  displayName?: string;
  device?: string;
  providerLabel?: string;
  contextLength?: number;
  slot?: string | number;
  replica?: string | number;
  parallel?: string | number;
  accelerator?: string;
  apiBase?: string;
}

interface EncodedModelSlug {
  name: string;
  contextLength?: number;
  parallel?: number;
  accelerator?: string;
  replica?: number;
}

function titleToken(token: string): string {
  if (/^(gguf|awq|gptq)$/i.test(token) || /^(fp|bf|int)\d+$/i.test(token))
    return token.toUpperCase();
  const version = token.match(/^([a-z]+)(\d+)$/i);
  if (version)
    return version[1].length <= 4
      ? token.toUpperCase()
      : version[1][0].toUpperCase() +
          version[1].slice(1).toLowerCase() +
          version[2];
  const size = token.match(/^(\d+(?:\.\d+)?)([bmk])$/i);
  if (size) return size[1] + size[2].toUpperCase();
  return token[0].toUpperCase() + token.slice(1).toLowerCase();
}

function parseEncodedModelSlug(
  value?: string,
): EncodedModelSlug | undefined {
  const slug = (value ?? "").trim();
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)+$/i.test(slug)) return undefined;
  const tokens = slug.split(/[-_]/);
  const hasContext = tokens.some((token) => /^ctx\d+$/i.test(token));
  const hasAccelerator = tokens.some(
    (token, index) =>
      index > 0 &&
      /^(cuda|gpu|gtx|rtx|cpu|metal|vulkan|rocm)\d*$/i.test(token) &&
      (index >= tokens.length - 2 ||
        /^(ctx\d+|p\d+|r\d+)$/i.test(tokens[index + 1] ?? "")),
  );
  if (!hasContext && !hasAccelerator) return undefined;
  const parsed: EncodedModelSlug = { name: "" };
  const nameTokens: string[] = [];
  tokens.forEach((token, index) => {
    const context = token.match(/^ctx(\d+)$/i);
    const accelerator =
      index > 0 &&
      (index >= tokens.length - 2 ||
        /^(ctx\d+|p\d+|r\d+)$/i.test(tokens[index + 1] ?? ""))
        ? token.match(/^(cuda|gpu|gtx|rtx|cpu|metal|vulkan|rocm)(\d*)$/i)
        : null;
    const parallel = token.match(/^p(\d+)$/i);
    const replica = token.match(/^r(\d+)$/i);
    if (context) parsed.contextLength = Number(context[1]);
    else if (accelerator)
      parsed.accelerator = accelerator[2]
        ? `${accelerator[1].toUpperCase()} ${accelerator[2]}`
        : accelerator[1].toUpperCase();
    else if (parallel && index > 0) parsed.parallel = Number(parallel[1]);
    else if (replica && index === tokens.length - 1)
      parsed.replica = Number(replica[1]);
    else nameTokens.push(token);
  });
  if (!nameTokens.length) return undefined;
  const words: string[] = [];
  for (let i = 0; i < nameTokens.length; i++) {
    const token = nameTokens[i];
    const next = nameTokens[i + 1] ?? "";
    const after = nameTokens[i + 2] ?? "";
    if (/^q\d+$/i.test(token) && /^[a-z0-9]$/i.test(next)) {
      const parts = [token.toUpperCase(), next.toUpperCase()];
      i++;
      if (/^[a-z]$/i.test(after)) {
        parts.push(after.toUpperCase());
        i++;
      }
      words.push(parts.join("_"));
      continue;
    }
    const version = token.match(/^([a-z]+)(\d+)$/i);
    if (version && /^\d+$/.test(next)) {
      words.push(`${titleToken(token)}.${next}`);
      i++;
      continue;
    }
    if (/^\d+$/.test(token) && /^(\d+)([bmk])$/i.test(next)) {
      const size = next.match(/^(\d+)([bmk])$/i)!;
      words.push(`${token}.${size[1]}${size[2].toUpperCase()}`);
      i++;
      continue;
    }
    words.push(titleToken(token));
  }
  parsed.name = words.join(" ");
  return parsed;
}

export function humanizeModelSlug(value?: string): string | undefined {
  return parseEncodedModelSlug(value)?.name;
}

function replicaLabel(replica?: string | number): string {
  return replica !== undefined && String(replica).trim()
    ? `replica ${String(replica).trim()}`
    : "";
}

const placeholderAlias = /^fleet(?:[-_ ]?[a-z0-9]+)?$/i;
const placeholderToken = /\bfleet[-_ ]?[a-z0-9]+\b/gi;

export function isPlaceholderModelAlias(value?: string): boolean {
  return placeholderAlias.test((value ?? "").trim());
}

function cleanLabel(value?: string): string {
  return (value ?? "")
    .replace(placeholderToken, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s·\-:\/|()]+|[\s·\-:\/|()]+$/g, "")
    .trim();
}

function contextLabel(contextLength?: number): string {
  if (!contextLength || !Number.isFinite(contextLength) || contextLength <= 0)
    return "";
  return contextLength >= 1024 && contextLength % 1024 === 0
    ? `${contextLength / 1024}K ctx`
    : `${contextLength} ctx`;
}

function slotLabel(identity: ModelIdentity): string {
  const replica = replicaLabel(
    identity.replica ?? parseEncodedModelSlug(identity.id)?.replica,
  );
  if (replica) return replica;
  if (identity.slot !== undefined && String(identity.slot).trim())
    return `slot ${String(identity.slot).trim()}`;
  try {
    const port = new URL(identity.apiBase || "").port;
    return port ? `port ${port}` : "";
  } catch {
    return "";
  }
}

function identityParts(identity: ModelIdentity): string[] {
  return [
    cleanLabel(identity.device),
    cleanLabel(identity.providerLabel),
    contextLabel(identity.contextLength),
    slotLabel(identity),
  ].filter(Boolean);
}

export function modelDisplayName(identity: ModelIdentity): string {
  const parsed =
    parseEncodedModelSlug(identity.displayName) ??
    parseEncodedModelSlug(identity.title) ??
    parseEncodedModelSlug(identity.id);
  if (parsed)
    return [
      parsed.name,
      contextLabel(identity.contextLength ?? parsed.contextLength),
      replicaLabel(identity.replica ?? parsed.replica) ||
        (identity.contextLength ?? parsed.contextLength
          ? ""
          : (identity.accelerator ?? parsed.accelerator ?? "")),
    ]
      .filter(Boolean)
      .join(" · ");
  const display = cleanLabel(identity.displayName);
  if (display)
    return identity.replica !== undefined
      ? [display, contextLabel(identity.contextLength), replicaLabel(identity.replica)]
          .filter(Boolean)
          .join(" · ")
      : display;
  const meaningful =
    cleanLabel(identity.title) ||
    (identity.id === "AUTODETECT" ? "" : cleanLabel(identity.id));
  const placeholderSeen = /\bfleet[-_ ]?[a-z0-9]+\b/i.test(
    identity.title ?? "",
  );
  if (meaningful && !placeholderSeen) return meaningful;
  const parts = [
    ...(meaningful ? [meaningful] : []),
    ...identityParts(identity),
  ].filter((part, i, all) => all.indexOf(part) === i);
  if (parts.length) return parts.join(" · ");
  return identity.id === "AUTODETECT"
    ? "autodetect models"
    : "Model server model";
}

export function modelDisplayNames(identities: ModelIdentity[]): string[] {
  const bases = identities.map(modelDisplayName);
  const levels: ((item: ModelIdentity) => string)[][] = [
    [(item) => cleanLabel(item.device)],
    [(item) => cleanLabel(item.device), (item) => contextLabel(item.contextLength)],
    [
      (item) => cleanLabel(item.device),
      (item) => contextLabel(item.contextLength),
      slotLabel,
    ],
    [(item) => contextLabel(item.contextLength), slotLabel],
    [slotLabel],
  ];
  return bases.map((base, index) => {
    const group = identities.filter((_, i) => bases[i] === base);
    if (group.length < 2) return base;
    for (const level of levels) {
      const labels = group.map((item) =>
        [base, ...level.map((pick) => pick(item)).filter((part) => part && !base.includes(part))].join(" · "),
      );
      if (new Set(labels).size === group.length)
        return labels[group.indexOf(identities[index])];
    }
    const ordinal = identities
      .slice(0, index + 1)
      .filter((_, i) => bases[i] === base).length;
    return base + " \u00b7 instance " + ordinal;
  });
}

function textField(raw: any, fields: string[]): string | undefined {
  for (const field of fields) {
    const value = raw?.[field];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value))
      return String(value);
  }
  return undefined;
}

export function normalizeModelIdentity(
  raw: unknown,
  fallback: ModelIdentity = {},
): ModelIdentity & { id: string } {
  if (typeof raw === "string") {
    const parsed = parseEncodedModelSlug(raw);
    return parsed
      ? {
          ...fallback,
          id: raw,
          displayName: fallback.displayName ?? parsed.name,
          contextLength: fallback.contextLength ?? parsed.contextLength,
          ...(parsed.parallel !== undefined && fallback.parallel === undefined
            ? { parallel: parsed.parallel }
            : {}),
          ...(parsed.accelerator && !fallback.accelerator
            ? { accelerator: parsed.accelerator }
            : {}),
          ...(parsed.replica !== undefined && fallback.replica === undefined
            ? { replica: parsed.replica }
            : {}),
        }
      : { ...fallback, id: raw };
  }
  const source: any = raw && typeof raw === "object" ? raw : {};
  const nested =
    source.modelInfo ?? source.metadata ?? source.liveMetadata ?? {};
  const merged = { ...nested, ...source };
  const context = Number(
    merged.contextLength ?? merged.context ?? merged.ctx ?? merged.maxContextLength,
  );
  const slot = merged.slot ?? merged.slotId ?? merged.instance ?? merged.parallelSlot;
  const replica = merged.replica ?? merged.replicaId;
  const parallel = merged.parallel ?? merged.parallelSlots;
  const acceleratorRaw =
    merged.accelerator ?? merged.gpu ?? merged.cuda ?? merged.deviceAccelerator;
  const identity: ModelIdentity & { id: string } = {
    ...fallback,
    id:
      textField(merged, ["id", "model", "name", "title"]) ?? fallback.id ?? "",
  };
  const displayName = textField(merged, [
    "displayName",
    "label",
    "modelName",
    "baseModel",
  ]);
  const title = textField(merged, ["title", "name"]);
  const device = textField(merged, [
    "device",
    "deviceName",
    "originName",
    "host",
  ]);
  const providerLabel = textField(merged, ["providerLabel"]);
  const apiBase = textField(merged, ["apiBase", "endpoint", "inferenceUrl"]);
  const parsed =
    parseEncodedModelSlug(identity.id) ??
    parseEncodedModelSlug(displayName) ??
    parseEncodedModelSlug(title);
  if (displayName)
    identity.displayName = humanizeModelSlug(displayName) ?? displayName;
  else if (parsed) identity.displayName = parsed.name;
  if (
    title &&
    title !== identity.id &&
    !/\bfleet[-_ ]?[a-z0-9]+\b/i.test(title) &&
    !humanizeModelSlug(title)
  )
    identity.title = title;
  if (device) identity.device = device;
  if (providerLabel) identity.providerLabel = providerLabel;
  if (apiBase) identity.apiBase = apiBase;
  if (Number.isFinite(context) && context > 0)
    identity.contextLength = context;
  else if (parsed?.contextLength) identity.contextLength = parsed.contextLength;
  if (slot !== undefined && String(slot).trim()) identity.slot = slot;
  const replicaValue = replica ?? parsed?.replica;
  if (replicaValue !== undefined && String(replicaValue).trim())
    identity.replica = replicaValue;
  const parallelValue = parallel ?? parsed?.parallel;
  if (parallelValue !== undefined && String(parallelValue).trim())
    identity.parallel = parallelValue;
  if (acceleratorRaw !== undefined && String(acceleratorRaw).trim())
    identity.accelerator =
      typeof acceleratorRaw === "number"
        ? `GPU ${acceleratorRaw}`
        : String(acceleratorRaw).trim();
  else if (parsed?.accelerator) identity.accelerator = parsed.accelerator;
  return identity;
}

export function scrubPlaceholderAliases(text: string): string {
  return text.replace(
    /\bfleet[-_ ]?[a-z0-9]+\b(?:\s*\(([^)]+)\))?/gi,
    (_match, device) => device ?? "model server model",
  );
}
