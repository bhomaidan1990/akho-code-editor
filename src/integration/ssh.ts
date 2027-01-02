import {
  isPlaceholderModelAlias,
  modelDisplayName,
  modelDisplayNames,
} from "../features/editor/modelLocation.ts";
import { fetchWithTimeout } from "./apiClient.ts";
import type { HostContext, SshModule } from "./context.ts";
import { normalizeModels } from "./providers.ts";

export function createSshModule(ctx: HostContext): SshModule {
  const session = ctx.session;
  function installSshBridge() {
    const frame = document.getElementById(
      "chat-frame",
    ) as HTMLIFrameElement | null;
    if (!frame) return;
    const list = async () => {
      const hosts = await ctx.host().sshHosts();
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
          session.knownSshMachines.set(String(entry.host).toLowerCase(), entry);
          session.knownSshMachines.set(String(label).toLowerCase(), entry);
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
      const machine = session.knownSshMachines.get(wanted.toLowerCase());
      const hostName = String(machine?.host ?? wanted);
      const label = machine?.displayName ?? machine?.label ?? hostName;
      if (connected) {
        const result = await ctx.host().saveProvider({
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
        await ctx.host().connectSsh(hostName, true, {
          user: machine?.user,
          sshPort: machine?.sshPort,
          provider: machine?.provider,
          remotePort: machine?.remotePort,
        });
        const info = await ctx.host().settings();
        for (const provider of info.providers) {
          if (
            provider.origin === "ssh" &&
            provider.originName === hostName
          ) {
            await ctx.host().removeProvider(provider.id);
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
    if (session.sshBridgeFrame !== frame) {
      session.sshBridgeFrame = frame;
      frame.addEventListener("load", install);
    }
    if (!session.sshBridgeListening) {
      session.sshBridgeListening = true;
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
  return {
    api: {
    async sshHosts() {
      const body = await ctx.api("/api/ssh/status", {}, false, 10000);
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
        `${ctx.backendUrl}/api/ssh/connect`,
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
    async setSshConnected(id, connected) {
      const result = await ctx.host().connectSsh(id, !connected);
      if (connected && !result.connected) {
        throw new Error(
          result.error ?? result.message ?? `SSH connect to ${id} failed`,
        );
      }
    },
    onSshStatus(handler) {
      ctx.handlers.sshStatus.push(handler);
    },    },
    installSshBridge,
  };
}
