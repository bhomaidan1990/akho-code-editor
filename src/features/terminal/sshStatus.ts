import type { SshHostInfo, SshStatus } from "../../integration/hostApi.ts";
import type { McpNotice } from "../shared/mcpNotices.ts";
import {
  isPlaceholderModelAlias,
  scrubPlaceholderAliases,
} from "../editor/modelLocation.ts";

export function sshToggleLabel(status?: SshStatus): "Connect" | "Disconnect" {
  return status && status.state !== "failed" ? "Disconnect" : "Connect";
}

export function sshStatusDetail(status?: SshStatus): string {
  return scrubPlaceholderAliases(status?.detail ?? "Disconnected");
}

/** Defense in depth: the editor re-validates before rendering a link. */
function validatedApprovalUrl(url?: string): string | undefined {
  if (!url || !URL.canParse(url)) return undefined;
  const parsed = new URL(url);
  return parsed.protocol === "https:" &&
    parsed.hostname === "login.tailscale.com" &&
    parsed.pathname.startsWith("/a/") &&
    parsed.pathname.length > 3
    ? parsed.href
    : undefined;
}

/**
 * Prominent approval notice for one machine, deduped by provider id
 * so one attempt never stacks cards. Null once auth resolves.
 * Invalid or missing URL falls back to a text-only notice.
 */
export function sshApprovalNotice(
  providerId: string,
  label: string,
  status?: SshStatus,
): McpNotice | null {
  if (!status?.authRequired) return null;
  const href = validatedApprovalUrl(status.approvalUrl);
  return {
    level: "warning",
    title: `Approve SSH access to ${scrubPlaceholderAliases(label)}`,
    message: scrubPlaceholderAliases(status.detail),
    dedupeKey: `ssh-approval:${providerId}`,
    autoDismissMs: 0,
    actions: href
      ? [
          {
            id: `ssh-approve:${providerId}`,
            label: "Approve",
            style: "primary",
            href,
          },
        ]
      : undefined,
  };
}

interface SshToggleMachine {
  host: string;
  label: string;
  connected: boolean;
  user?: string;
  sshPort?: number;
  provider?: string;
  remotePort?: number;
}

interface SshToggleDesktop {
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
  saveProvider(input: unknown): Promise<{ warning?: string }>;
  sshHosts(): Promise<SshHostInfo[]>;
}

export async function toggleSshMachine(
  desktop: SshToggleDesktop,
  machine: SshToggleMachine,
): Promise<{ connected: boolean; models: string[]; approvalUrl?: string }> {
  const host = machine.host.trim();
  if (!host) throw new Error("unknown SSH device: empty host");
  const label = scrubPlaceholderAliases(machine.label || host);
  const options = {
    user: machine.user,
    sshPort: machine.sshPort,
    provider: machine.provider,
    remotePort: machine.remotePort,
  };
  const result = await desktop.connectSsh(host, machine.connected, options);
  if (result.approvalUrl && !machine.connected) {
    return { connected: false, models: [], approvalUrl: result.approvalUrl };
  }
  if (machine.connected) {
    if (result.connected) {
      throw new Error(
        scrubPlaceholderAliases(
          result.error ??
            result.message ??
            `SSH disconnect from ${label} did not disconnect.`,
        ),
      );
    }
    const hosts = await desktop.sshHosts();
    const row = hosts.find(
      (entry) => entry.host.toLowerCase() === host.toLowerCase(),
    );
    if (row?.connected) {
      throw new Error(
        `SSH disconnect from ${label} did not disconnect: status still connected. Click Disconnect again.`,
      );
    }
    return { connected: false, models: [] };
  }
  if (!result.connected) {
    throw new Error(
      scrubPlaceholderAliases(
        result.error ?? result.message ?? `${label} did not connect.`,
      ),
    );
  }
  if (!(result.inferenceUrl || result.ollamaUrl)) {
    throw new Error(
      `${label} connected over SSH but returned no model server endpoint. Check the remote LlamaRack / llama.cpp server, then click Connect again.`,
    );
  }
  const provider = machine.provider ?? result.provider ?? "llamarack";
  const saved = await desktop.saveProvider({
    title: label,
    ssh: {
      mode: "managed",
      host,
      user: machine.user,
      sshPort: machine.sshPort,
      provider,
      remotePort:
        machine.remotePort ??
        result.remotePort ??
        (provider === "ollama" ? 11434 : 8888),
      autoConnect: false,
    },
  });
  if (saved.warning && !saved.warning.startsWith("SSH tunnel connected")) {
    throw new Error(scrubPlaceholderAliases(saved.warning));
  }
  const hosts = await desktop.sshHosts();
  const row = hosts.find(
    (entry) =>
      entry.host.toLowerCase() === host.toLowerCase() ||
      entry.displayName?.toLowerCase() === label.toLowerCase(),
  );
  if (!row?.connected) {
    throw new Error(
      `SSH connect to ${label} did not connect: status still disconnected${row?.error ? ` (${scrubPlaceholderAliases(row.error)})` : ""}. Check the machine is on and reachable, then click Connect again.`,
    );
  }
  const models = row.models.filter(
    (model) => model && !isPlaceholderModelAlias(model),
  );
  if (!models.length) {
    throw new Error(
      `SSH connected to ${label} but no models were discovered. Check the remote model server, then click Connect again.`,
    );
  }
  return { connected: true, models };
}
