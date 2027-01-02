import type {
  ChatModel,
  HostApi,
  ModelState,
  PlaintextSecretInfo,
  ProviderInfo,
  SshConnection,
} from "./hostApi.ts";
import { byId, element } from "./dom.ts";
import { askGentle, noticeGentle } from "./gentle.ts";
import {
  dedupeLocalTitle,
  formatEndpointDisplay,
  isPlaceholderModelAlias,
  modelDisplayName,
  modelDisplayNames,
  scrubPlaceholderAliases,
  sidebarModelLocation,
  type ModelIdentity,
} from "./modelLocation.ts";
import {
  sshApprovalNotice,
  sshStatusDetail,
  sshToggleLabel,
  toggleSshMachine,
} from "./sshStatus.ts";
import {
  collectModelOverrides,
  mergeOverrideRowValues,
  modelsForOverrideRows,
  type OverrideRowValues,
} from "./modelOverrides.ts";
import {
  OllamaParallelLoadGate,
  OllamaParallelSaveGate,
  ollamaParallelErrorStatus,
  ollamaParallelLoadStatus,
  ollamaParallelResultMatches,
  ollamaParallelSaveStatus,
  validateOllamaParallelSettings,
} from "./ollamaParallelSettings.ts";
import { filterSettings } from "./searchSettings.ts";
import { savedLine } from "./settingsStatus.ts";
import {
  McpNoticeStore,
  mcpNoticeAutoDismissMs,
  type McpNotice,
} from "./mcpNotices.ts";

export function cleanEntryTitle(title: string, device?: string): string {
  let clean = title.replace(/ \(SSH: .+\)$/, "");
  if (device && clean.endsWith(` (${device})`))
    clean = clean.slice(0, -device.length - 3);
  return clean.trim();
}
export function deviceDisplayName(value?: string, fallback = "SSH"): string {
  return value
    ? modelDisplayName({ id: value, title: value, device: value })
    : fallback;
}

export interface SettingsDeps {
  desktop: HostApi;
  getActiveProjectId: () => string | null;
  syncChatBounds: () => void;
  showLogs: () => void;
  getApp: () => HTMLElement;
  resetWorkspaceSearch: () => void;
}

export function createSettingsPanel(deps: SettingsDeps) {
  const settings = byId("settings");
  const settingsMain = byId("settings-main");
  const settingsButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("#settings-nav button"),
  );
  let settingsChannel: BroadcastChannel | undefined;
  let mcpNoticeChannel: BroadcastChannel | undefined;
  let settingsOpener: HTMLElement | null = null;

  const providerLabels: Record<string, string> = {
    openai: "OpenAI",
    anthropic: "Anthropic",
    gemini: "Google Gemini",
    openrouter: "OpenRouter",
    mistral: "Mistral",
    deepseek: "DeepSeek",
    groq: "Groq",
    "openai-compatible": "OpenAI-compatible",
    ollama: "Ollama (legacy)",
    llamarack: "LlamaRack / llama.cpp",
  };

  function providerModelIdentity(
    provider: ProviderInfo,
    model: string,
    deviceOverride?: string,
  ): ModelIdentity {
    const info = provider.modelInfo;
    const title = cleanEntryTitle(provider.title, provider.originName);
    const generic =
      [
        "Local",
        "Local-OpenAI",
        "local openai",
        "Custom provider",
        "OpenAI",
        providerLabels[provider.provider],
      ].includes(title) || /^local(?:[- ]openai)?$/i.test(title);
    return {
      ...info,
      id: model,
      title: generic || title === model ? info?.title : title,
      device:
        deviceOverride ??
        info?.device ??
        provider.originName ??
        (provider.local ? "This PC" : undefined),
      providerLabel: providerLabels[provider.provider] ?? provider.provider,
      contextLength:
        info?.contextLength ?? provider.modelOverrides?.[model]?.contextLength,
      apiBase: provider.origin === "ssh" ? undefined : provider.apiBase,
    };
  }
  function providerModelNames(
    provider: ProviderInfo,
    deviceOverride?: string,
  ): string[] {
    return modelDisplayNames(
      provider.models.map((model) =>
        providerModelIdentity(provider, model, deviceOverride),
      ),
    );
  }
  function chatModelIdentity(model: ChatModel): ModelIdentity {
    const device = model.device ?? model.modelInfo?.device ?? model.originName;
    return {
      ...model.modelInfo,
      id: model.modelInfo?.id ?? model.key ?? model.title,
      displayName: model.displayName ?? model.modelInfo?.displayName,
      title: /^local(?:[- ]openai)?$/i.test(
        cleanEntryTitle(model.title, device),
      )
        ? undefined
        : cleanEntryTitle(model.title, device).replace(/ \([^)]*\)$/, ""),
      device,
      providerLabel: providerLabels[model.provider] ?? model.provider,
      contextLength: model.contextLength ?? model.modelInfo?.contextLength,
      slot: model.slot ?? model.modelInfo?.slot,
      replica: model.replica ?? model.modelInfo?.replica,
      parallel: model.parallel ?? model.modelInfo?.parallel,
      accelerator: model.accelerator ?? model.modelInfo?.accelerator,
      apiBase: model.origin === "ssh" ? undefined : model.apiBase,
    };
  }
  // Marked examples only: placeholder text, never defaults or logic.
  const modelPlaceholders: Record<string, string> = {
    openai: "Example: model-id-from-provider-docs",
    anthropic: "Example: model-id-from-provider-docs",
    gemini: "Example: model-id-from-provider-docs",
    openrouter: "Example: provider/model-id",
    mistral: "Example: model-id-from-provider-docs",
    deepseek: "Example: model-id-from-provider-docs",
    groq: "Example: model-id-from-provider-docs",
    "openai-compatible": "Example: my-model",
    ollama: "Leave empty to use every model on the server",
    llamarack: "Leave empty to discover models from the server",
  };

  const overlays = ["settings", "palette", "folder-browser"].map((id) =>
    byId(id),
  );

  let modelState: ModelState | undefined;

  const selectSignatures = new WeakMap<HTMLSelectElement, string>();
  function setSelectOptions(
    select: HTMLSelectElement,
    options: HTMLOptionElement[],
  ) {
    const signature = options
      .map(
        (o) =>
          `${o.value}\u0000${o.textContent}\u0000${o.selected}\u0000${o.disabled}`,
      )
      .join("\u0001");
    if (selectSignatures.get(select) === signature) return;
    // Never rebuild the focused select: that closes its open dropdown.
    if (document.activeElement === select) return;
    selectSignatures.set(select, signature);
    select.replaceChildren(...options);
  }

  function renderSettingsState() {
    // Settings can open before a workspace is ready, or from Home after
    // leaving a workspace. Only an active workspace can receive changes.
    const ready = Boolean(deps.getActiveProjectId() && modelState);
    for (const select of document.querySelectorAll<HTMLSelectElement>(
      ".task-models select, #config-profile",
    )) {
      select.disabled = !ready;
      select.title = ready ? "" : "Open a folder to choose models";
    }
    byId<HTMLButtonElement>("auto-compact").disabled = !ready;
    if (!deps.getActiveProjectId() || !modelState) {
      byId<HTMLInputElement>("compact-threshold").disabled = true;
      return;
    }
    const profile = byId<HTMLSelectElement>("config-profile");
    setSelectOptions(profile, [
      ...modelState.profiles.map((p) =>
        Object.assign(element("option", "", p.title), {
          value: p.id,
          selected: p.id === modelState!.selectedProfileId,
        }),
      ),
      Object.assign(element("option", "", "+ New config..."), {
        value: "__new__",
      }),
    ]);
    for (const select of document.querySelectorAll<HTMLSelectElement>(
      ".task-models select",
    )) {
      const role = modelState.roles[select.dataset.role!];
      const canOff = ["autocomplete", "embed", "imageDescription"].includes(
        select.dataset.role!,
      );
      const displayNames = modelDisplayNames(
        (role?.models ?? []).map(chatModelIdentity),
      );
      const qualify = (m: ChatModel, index: number) => {
        const clean = displayNames[index];
        if (m.origin === "ssh") {
          const device = deviceDisplayName(
            m.device ?? m.modelInfo?.device ?? m.originName,
          );
          return clean.includes(device) ? clean : `${clean} · ${device}`;
        }
        const { kind } = modelLocation(
          m.provider,
          m.apiBase,
          "",
          [],
          m.origin,
          m.originName,
        );
        const where =
          m.provider === "transformers.js"
            ? "built in"
            : kind === "ssh"
              ? ""
              : kind === "local"
                ? "local"
                : (providerLabels[m.provider] ?? m.provider).toLowerCase();
        return where && !clean.toLowerCase().includes(where)
          ? `${clean} · ${where}`
          : clean;
      };
      setSelectOptions(select, [
        ...(canOff || (!role?.selected && role?.models.length)
          ? [
              Object.assign(
                element("option", "", canOff ? "Off" : "Choose a model"),
                {
                  value: "",
                  selected: !role?.selected,
                  disabled: !canOff,
                },
              ),
            ]
          : []),
        ...(role?.models.length
          ? role.models.map((m, index) =>
              Object.assign(element("option", "", qualify(m, index)), {
                value:
                  select.dataset.role === "imageDescription"
                    ? m.title
                    : (m.key ?? m.title),
                selected:
                  (select.dataset.role === "imageDescription"
                    ? m.title
                    : (m.key ?? m.title)) === role.selected,
              }),
            )
          : canOff
            ? []
            : [Object.assign(element("option", "", "Off"), { value: "" })]),
      ]);
      select.disabled = !role?.models.length && !canOff;
    }
    const { enabled, thresholdPercent } = modelState.autoCompact;
    byId("auto-compact").setAttribute("aria-checked", String(enabled));
    byId<HTMLInputElement>("compact-threshold").value = String(thresholdPercent);
    byId<HTMLInputElement>("compact-threshold").disabled = !enabled;
    byId("compact-threshold-value").textContent = `${thresholdPercent}%`;
  }

  const LEGACY_OLLAMA_STORAGE_KEY = "akho.legacyOllamaEnabled";
  let existingLegacyOllama = false;
  function legacyOllamaEnabled() {
    try {
      return localStorage.getItem(LEGACY_OLLAMA_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  }
  function syncLegacyOllamaUi(legacy: boolean) {
    const visible = legacy || existingLegacyOllama || legacyOllamaEnabled();
    byId("ollama-edit").hidden = !visible;
    const providerOption = byId<HTMLSelectElement>("provider-kind").querySelector<HTMLOptionElement>("option[value=ollama]");
    if (providerOption) providerOption.hidden = providerOption.disabled = !visible;
    const startOption = byId<HTMLSelectElement>("ssh-mode").querySelector<HTMLOptionElement>("option[value=start]");
    if (startOption) startOption.hidden = startOption.disabled = !visible;
    if (!visible) return;
    wireOllamaParallel();
    if (
      !ollamaParallelDirty &&
      !ollamaParallelSaveGate.saving &&
      ollamaParallelLoadedScope === null
    ) {
      void loadOllamaParallel();
    }
  }

  function applySettingsSearch(query: string) {
    const q = query.trim().toLowerCase();
    const section = document.querySelector<HTMLElement>(
      '#settings-nav [aria-current="true"]',
    )?.dataset.section;
    const blocks = document.querySelectorAll<HTMLElement>(
      "#settings-form .setting-block",
    );
    for (const block of blocks) {
      if (section) block.hidden = !q && block.dataset.section !== section;
    }
    byId("settings-search-status").textContent = filterSettings(blocks, q);
    byId("settings-main").scrollTop = 0;
  }

  function leaveConfigTab() {
    if (!settingsMain.dataset.tab) return;
    deps.desktop.setChatVisible(false);
    delete settingsMain.dataset.tab;
    deps.syncChatBounds();
    deps.desktop.sendToChat("navigateTo", { path: "/" });
  }

  function showSettingsSection(button: HTMLButtonElement, fromChat = false) {
    const { section, configTab } = button.dataset;
    for (const other of settingsButtons) {
      other.removeAttribute("aria-current");
      other.tabIndex = other === button ? 0 : -1;
    }
    button.setAttribute("aria-current", "true");
    button.scrollIntoView({ block: "nearest" });
    const search = byId<HTMLInputElement>("settings-search");
    if (search.value) {
      search.value = "";
      applySettingsSearch("");
    }
    search.disabled = !!configTab;
    settingsMain.scrollTop = 0;
    if (configTab) {
      settingsMain.dataset.tab = configTab;
      deps.syncChatBounds();
      if (!fromChat) {
        deps.desktop.sendToChat("navigateTo", { path: `/config?tab=${configTab}` });
      }
      return;
    }
    leaveConfigTab();
    for (const block of document.querySelectorAll<HTMLElement>(
      "#settings-form .setting-block",
    )) {
      block.hidden = block.dataset.section !== section;
    }
  }

  function connectSettings(projectId: string) {
    const channel = new BroadcastChannel(`settings:${projectId}`);
    channel.onmessage = ({ data }) => {
      if (data === "back") {
        if (settingsMain.dataset.tab) {
          delete settingsMain.dataset.tab;
          closeOverlays();
        }
        return;
      }
      if (data === "navigation" && settingsMain.dataset.tab) {
        deps.desktop.sendToChat("desktop/focusSettings", "navigation");
        byId("settings-nav")
          .querySelector<HTMLElement>("[aria-current]")
          ?.focus();
        return;
      }
      const button =
        settingsButtons.find(
          (item) =>
            item.dataset.configTab && item.dataset.configTab === data?.tab,
        ) ??
        (data?.tab === "models"
          ? settingsButtons.find((item) => item.dataset.section === "models")
          : undefined);
      if (!button) return;
      if (!data.fromWorkbench) {
        if (settings.hidden) void openSettings(button, true);
        else showSettingsSection(button, true);
        if (!button.dataset.configTab) channel.postMessage("dismiss");
      }
      if (settingsMain.dataset.tab === data.tab) {
        deps.desktop.setChatVisible(true);
        if (!data.fromWorkbench)
          deps.desktop.sendToChat("desktop/focusSettings", "content");
      }
    };
    return channel;
  }

  // MCP info cards live here, centered at center bottom, outside
  // the chat section. Chat forwards them over BroadcastChannel, the
  // same mechanism as settings. Cards and behavior are unchanged.
  const mcpNoticeStore = new McpNoticeStore();
  const mcpNoticeTimers = new Map<string, ReturnType<typeof setTimeout>>();

  function renderMcpNotices() {
    const container = byId("mcp-notices");
    container.replaceChildren(
      ...mcpNoticeStore.visible().map((notice) => {
        const card = element("div", "mcp-notice");
        card.dataset.level = notice.level;
        card.setAttribute("role", "status");
        const dismiss = () => {
          mcpNoticeStore.remove(notice.dedupeKey);
          renderMcpNotices();
        };
        const head = element("div", "mcp-notice-head");
        const icon = element(
          "span",
          "mcp-notice-icon",
          notice.level === "success"
            ? "\u2713"
            : notice.level === "error"
              ? "\u00d7"
              : "i",
        );
        icon.setAttribute("aria-hidden", "true");
        const body = element("div");
        if (notice.title) {
          body.append(element("div", "mcp-notice-title", notice.title));
        }
        if (notice.progress !== null) {
          body.append(
            element(
              "div",
              "mcp-notice-message",
              notice.message.replace(" tools available.", " tools"),
            ),
          );
        }
        const close = element("button", "mcp-notice-close", "\u00d7");
        close.setAttribute("aria-label", "Dismiss");
        close.onclick = dismiss;
        head.append(icon, body, close);
        card.append(head);
        if (notice.progress !== undefined) {
          const bar = element("div", "mcp-notice-progress");
          const fill = element("div");
          if (notice.progress === null) fill.className = "connecting";
          else fill.style.width = `${Math.round(notice.progress * 100)}%`;
          bar.append(fill);
          card.append(bar);
        }
        const actions = element("div", "mcp-notice-actions");
        if (notice.details) {
          const details = element("code", "mcp-notice-details", notice.details);
          details.hidden = true;
          const toggle = element("button", "", "Details");
          toggle.onclick = () => {
            details.hidden = !details.hidden;
            toggle.textContent = details.hidden ? "Details" : "Hide details";
          };
          card.append(details);
          actions.append(toggle);
        }
        if (notice.level === "error") {
          const copy = element("button", "", "Copy details");
          copy.onclick = async () => {
            try {
              await navigator.clipboard.writeText(
                [notice.title, notice.message, notice.details]
                  .filter(Boolean)
                  .join("\n\n"),
              );
            } catch {
              copy.textContent = "Copy failed";
            }
          };
          const logs = element("button", "", "View logs");
          logs.onclick = deps.showLogs;
          actions.append(copy, logs);
        }
        for (const action of notice.actions ?? []) {
          if (action.href) {
            // Approval link: opens in the system browser via the
            // window-open handler. Card stays until auth resolves.
            const link = element(
              "a",
              action.style === "primary" ? "primary" : "",
              action.label,
            );
            link.href = action.href;
            link.target = "_blank";
            link.rel = "noreferrer";
            actions.append(link);
            continue;
          }
          const button = element(
            "button",
            action.style === "primary" ? "primary" : "",
            action.label,
          );
          button.onclick = () => {
            if (action.id.startsWith("mcp-retry:")) {
              mcpNoticeChannel?.postMessage({
                retry: action.id.slice("mcp-retry:".length),
              });
            }
            dismiss();
          };
          actions.append(button);
        }
        if (actions.childElementCount) card.append(actions);
        return card;
      }),
    );
  }

  // SSH approval requests surface in the same compact cards, outside
  // the chat write section, never only in terminal logs or Settings.
  async function syncSshApprovalNotices() {
    const info = await deps.desktop.settings();
    for (const provider of info.providers) {
      if (!provider.ssh) continue;
      const notice = sshApprovalNotice(
        provider.id,
        scrubPlaceholderAliases(provider.title),
        provider.sshStatus,
      );
      if (notice) mcpNoticeStore.upsert(notice);
      else mcpNoticeStore.remove(`ssh-approval:${provider.id}`);
    }
    renderMcpNotices();
  }

  function connectMcpNotices(projectId: string) {
    const channel = new BroadcastChannel(`mcp-notices:${projectId}`);
    channel.onmessage = ({ data }) => {
      if (typeof data?.dismiss === "string") {
        mcpNoticeStore.remove(data.dismiss);
        renderMcpNotices();
        return;
      }
      const notice = data?.notice as McpNotice | undefined;
      if (!notice?.dedupeKey || !notice.message) return;
      mcpNoticeStore.upsert(notice);
      renderMcpNotices();
      clearTimeout(mcpNoticeTimers.get(notice.dedupeKey));
      const auto = mcpNoticeAutoDismissMs(notice);
      if (auto > 0) {
        mcpNoticeTimers.set(
          notice.dedupeKey,
          setTimeout(() => {
            mcpNoticeStore.remove(notice.dedupeKey);
            renderMcpNotices();
          }, auto),
        );
      }
    };
    return channel;
  }

  function wireSettingsPage() {
    byId<HTMLSelectElement>("config-profile").onchange = (event) => {
      const value = (event.target as HTMLSelectElement).value;
      if (value === "__new__") {
        deps.desktop.sendToChat("desktop/newConfig", undefined);
        renderSettingsState();
        return;
      }
      deps.desktop.sendToChat("desktop/selectProfile", { id: value });
    };
    for (const select of document.querySelectorAll<HTMLSelectElement>(
      ".task-models select",
    )) {
      select.onchange = () => {
        if (select.dataset.role === "imageDescription") {
          deps.desktop.sendToChat("desktop/updateSharedConfig", {
            imageDescriptionModel: select.value,
          });
          return;
        }
        const roles =
          select.dataset.role === "edit"
            ? ["edit", "apply"]
            : [select.dataset.role!];
        for (const role of roles) {
          deps.desktop.sendToChat("desktop/selectModel", {
            role,
            title: select.value,
          });
        }
      };
    }
    byId("auto-compact").onclick = () => {
      const enabled =
        byId("auto-compact").getAttribute("aria-checked") !== "true";
      byId("auto-compact").setAttribute("aria-checked", String(enabled));
      byId<HTMLInputElement>("compact-threshold").disabled = !enabled;
      deps.desktop.sendToChat("desktop/updateSharedConfig", {
        autoCompactEnabled: enabled,
      });
    };
    const threshold = byId<HTMLInputElement>("compact-threshold");
    threshold.oninput = () => {
      byId("compact-threshold-value").textContent = `${threshold.value}%`;
    };
    threshold.onchange = () =>
      deps.desktop.sendToChat("desktop/updateSharedConfig", {
        autoCompactThresholdPercent: Number(threshold.value),
      });
    byId("server-add").onclick = byId("server-ssh").onclick = (event) => {
      const add = byId<HTMLDetailsElement>("provider-add");
      resetProviderForm();
      add.open = true;
      if (event.currentTarget === byId("server-ssh")) {
        add.querySelector<HTMLButtonElement>('[data-connection="ssh"]')!.click();
        byId("ssh-host").focus();
      }
      add.scrollIntoView({ block: "nearest" });
    };
    for (const button of settingsButtons) {
      button.onclick = () => showSettingsSection(button);
    }
    byId("settings-nav").onkeydown = (event) => {
      const buttons = settingsButtons.filter((button) => !button.disabled);
      const index = buttons.indexOf(event.target as HTMLButtonElement);
      if (event.key === "Tab" && !event.shiftKey && settingsMain.dataset.tab) {
        event.preventDefault();
        deps.desktop.sendToChat("desktop/focusSettings", "content");
        settingsChannel?.postMessage("content");
        return;
      }
      const next = {
        ArrowDown: (index + 1) % buttons.length,
        ArrowUp: (index + buttons.length - 1) % buttons.length,
        Home: 0,
        End: buttons.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      buttons[next].focus();
      buttons[next].click();
    };
    byId<HTMLInputElement>("settings-search").oninput = (event) =>
      applySettingsSearch((event.target as HTMLInputElement).value);
    byId("settings-show-logs").onclick = deps.showLogs;
    byId("settings-copy-logs").onclick = () => void deps.desktop.copyLogs();
    byId("settings-save-logs").onclick = () => void deps.desktop.saveLogs();
  }

  const modelIcons = {
    local:
      '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    ssh: '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 9l2 2-2 2M11 13h4M8 20h8M12 16v4"/></svg>',
    remote:
      '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
    cloud:
      '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z"/></svg>',
  };

  function modelLocation(
    provider: string,
    apiBase: string | undefined,
    ollamaUrl: string,
    providers: ProviderInfo[] = [],
    origin?: string,
    originName?: string,
  ) {
    return sidebarModelLocation(
      provider,
      apiBase,
      ollamaUrl,
      providerLabels,
      providers,
      origin,
      originName,
    );
  }

  function pcIcon(cloud = false) {
    const icon = element("span", "pc-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = cloud
      ? '<svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.2 8.6 4.5 4.5 0 0 0 7 18z"/></svg>'
      : '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
    return icon;
  }
  function modelIcon() {
    const icon = element("span", "model-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML =
      '<svg viewBox="0 0 24 24"><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/></svg>';
    return icon;
  }
  function pcRowEl(label: string, status: string, tone: string) {
    const row = element("div", `provider pc-row ${tone}`);
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", tone === "cloud" ? `Cloud, ${status}` : `PC ${label}, ${status}`);
    row.title = row.getAttribute("aria-label") ?? "";
    row.dataset.deviceTone = tone;
    const text = element("div", "provider-text");
    text.append(
      element("span", "provider-name", label),
      element("span", "muted server-subline", status),
    );
    row.append(pcIcon(tone === "cloud"), text);
    return row;
  }
  function modelRowEl(name: string, where: string) {
    const row = element("div", "provider model-row");
    row.setAttribute("aria-label", `Model ${name} on ${where}`);
    row.title = `Model ${name} on ${where}`;
    const text = element("div", "provider-text");
    text.append(element("span", "provider-name", name));
    row.append(modelIcon(), text);
    return row;
  }

  function setOverlay(
    overlay: HTMLElement | undefined,
    switchingProject = false,
  ) {
    const leavingSettings = !settings.hidden && overlay !== settings;
    if (switchingProject && settingsMain.dataset.tab) {
      settingsChannel?.postMessage("dismiss");
      delete settingsMain.dataset.tab;
    } else if (leavingSettings) {
      leaveConfigTab();
    }
    for (const el of overlays) {
      el.hidden = el !== overlay;
    }
    // Settings is a page below the topbar, not a modal over it: keep the
    // topbar (theme toggle, search, menus, project tabs) controllable while
    // Settings is open, and inert only the workspace regions it covers.
    for (const child of deps.getApp().children) {
      if (child instanceof HTMLElement && child.id !== "topbar") {
        child.inert = overlay === settings;
      }
    }
    if (leavingSettings) deps.syncChatBounds();
    deps.desktop.setChatVisible(!overlay);
    if (leavingSettings && !overlay && !switchingProject) {
      if (settingsOpener) {
        deps.desktop.sendToChat("desktop/focusSettings", "navigation");
        settingsOpener.focus({ preventScroll: true });
      } else {
        deps.desktop.sendToChat("desktop/focusSettings", "content");
        deps.desktop.sendToChat("focusContinueInputWithoutClear", undefined);
      }
    }
  }

  function closeOverlays() {
    deps.resetWorkspaceSearch();
    setOverlay(undefined);
    byId("file-menu").hidden = true;
    byId("menu-file").setAttribute("aria-expanded", "false");
  }

  async function refreshWelcomeModels() {
    const box = byId("welcome-models");
    const info = await deps.desktop.settings().catch(() => null);
    const identities: ModelIdentity[] = [];
    const seen = new Set<string>();
    for (const provider of info?.providers ?? []) {
      for (const model of provider.models) {
        const identity = providerModelIdentity(provider, model);
        const key = identity.id + "|" + (identity.device ?? "");
        if (!seen.has(key)) {
          seen.add(key);
          identities.push(identity);
        }
      }
    }
    for (const model of info?.localInference?.models ?? []) {
      const identity: ModelIdentity = {
        ...info?.localInference?.modelInfo?.[model],
        id: model,
        device: "This PC",
        providerLabel:
          providerLabels[info?.localInference?.provider ?? ""] ??
          info?.localInference?.provider,
      };
      const key = identity.id + "|" + identity.device;
      if (!seen.has(key)) {
        seen.add(key);
        identities.push(identity);
      }
    }
    const models = modelDisplayNames(identities);
    if (!models.length) {
      box.replaceChildren(
        element(
          "p",
          "muted",
          "No model server models discovered yet. Connect LlamaRack / llama.cpp locally or via SSH in Settings.",
        ),
        Object.assign(
          element("button", "button secondary", "Open model servers"),
          {
            onclick: () => void openSettings(),
          },
        ),
      );
      return;
    }
    const list = element("ul", "model-list");
    list.append(
      ...models.map((name) => {
        const item = element("li");
        item.append(element("span", "dot ok"), element("span", "", name));
        return item;
      }),
    );
    box.replaceChildren(
      element(
        "p",
        "muted",
        "Discovered model servers. Pick a model in the chat composer.",
      ),
      list,
    );
  }

  // Provider being edited in the connect form (3A), or null when adding.
  // The form is write-only for keys: blank keeps, a value rotates,
  // "Remove stored key" deletes. UI payloads carry hasKey only.
  let editingProvider: ProviderInfo | null = null;
  let editingModelIds = new Map<string, string>();

  // Per-model context/output override rows, one per listed model.
  // Blank means engine defaults. Values round-trip through
  // modelOverrides helpers and are bounded again in main on save.
  // Values typed in the current form session, preserved only across
  // model-input changes. Cleared on every form reset so limits never
  // leak from one provider into another with the same model name.
  let preservedOverrideRows: Record<string, OverrideRowValues> = {};

  function clearModelOverrideRows() {
    preservedOverrideRows = {};
    byId("provider-model-overrides").replaceChildren();
  }

  function renderModelOverrideRows(overrides?: ProviderInfo["modelOverrides"]) {
    const container = byId("provider-model-overrides");
    const listed = byId<HTMLInputElement>("provider-models")
      .value.split(",")
      .map((m) => m.trim())
      .filter(Boolean)
      .map((m) => editingModelIds.get(m) ?? m);
    if (overrides) {
      // Editing a provider: its stored limits are the whole state.
      preservedOverrideRows = {};
    } else {
      container
        .querySelectorAll<HTMLElement>("[data-override-model]")
        .forEach((row) => {
          preservedOverrideRows[row.dataset.overrideModel!] = {
            contextLength: row.querySelector<HTMLInputElement>(
              "[data-override-context]",
            )!.value,
            maxTokens: row.querySelector<HTMLInputElement>("[data-override-max]")!
              .value,
          };
        });
    }
    const models = modelsForOverrideRows(listed, overrides);
    const values = mergeOverrideRowValues(
      models,
      overrides,
      preservedOverrideRows,
    );
    container.replaceChildren(
      ...models.map((model, index) => {
        const display =
          [...editingModelIds.entries()].find(([, id]) => id === model)?.[0] ??
          scrubPlaceholderAliases(model);
        const row = element("div", "provider-model-override");
        row.dataset.overrideModel = model;
        const label = element(
          "span",
          "muted",
          model === "AUTODETECT"
            ? "Discovered models (AUTODETECT) limits (optional)"
            : `${display} limits (optional)`,
        );
        const context = document.createElement("input");
        context.id = `provider-model-context-${index}`;
        context.name = context.id;
        context.autocomplete = "off";
        context.type = "number";
        context.min = "256";
        context.max = String(Number.MAX_SAFE_INTEGER);
        context.placeholder = "Context, e.g. 131072";
        context.dataset.overrideContext = "";
        context.value = values[model].contextLength;
        context.setAttribute("aria-label", `${display} context length`);
        const max = document.createElement("input");
        max.id = `provider-model-max-${index}`;
        max.name = max.id;
        max.autocomplete = "off";
        max.type = "number";
        max.min = "256";
        max.max = "262144";
        max.placeholder = "Max output, e.g. 32768";
        max.dataset.overrideMax = "";
        max.value = values[model].maxTokens;
        max.setAttribute("aria-label", `${display} max output tokens`);
        row.append(label, context, max);
        return row;
      }),
    );
  }

  function readModelOverrides() {
    const rows: Record<string, OverrideRowValues> = {};
    byId("provider-model-overrides")
      .querySelectorAll<HTMLElement>("[data-override-model]")
      .forEach((row) => {
        rows[row.dataset.overrideModel!] = {
          contextLength: row.querySelector<HTMLInputElement>(
            "[data-override-context]",
          )!.value,
          maxTokens: row.querySelector<HTMLInputElement>("[data-override-max]")!
            .value,
        };
      });
    return collectModelOverrides(rows);
  }

  function resetProviderForm() {
    editingProvider = null;
    editingModelIds = new Map();
    byId<HTMLFormElement>("provider-form").reset();
    clearModelOverrideRows();
    renderModelOverrideRows();
    byId("provider-error").textContent = "";
    byId("provider-add-summary").textContent = "Connect a provider";
    byId("provider-submit").textContent = "Connect";
    byId<HTMLInputElement>("provider-key").placeholder = "sk-...";
    byId<HTMLInputElement>("provider-key").disabled = false;
    byId("provider-clear-key-label").hidden = true;
    const kind = byId<HTMLSelectElement>("provider-kind");
    kind.value = "llamarack";
    kind.dispatchEvent(new Event("change"));
  }

  function startEditProvider(provider: ProviderInfo) {
    resetProviderForm();
    editingProvider = provider;
    const kind = byId<HTMLSelectElement>("provider-kind");
    const ssh = provider.ssh;
    if (ssh) {
      byId<HTMLInputElement>("ssh-name").value = scrubPlaceholderAliases(provider.title);
      byId<HTMLSelectElement>("ssh-mode").value =
        ssh.mode === "managed" && ssh.startOllama ? "start" : ssh.mode;
      byId<HTMLInputElement>("ssh-local").value = String(ssh.localPort ?? "");
      if (ssh.mode === "managed") {
        byId<HTMLInputElement>("ssh-host").value = ssh.user
          ? `${ssh.user}@${ssh.host}`
          : ssh.host;
        byId<HTMLInputElement>("ssh-port").value = String(ssh.sshPort ?? "");
        byId<HTMLInputElement>("ssh-remote").value = String(ssh.remotePort);
        byId<HTMLSelectElement>("ssh-port-mode").value = ssh.localPort
          ? "manual"
          : "auto";
      }
    }
    kind.value = ssh
      ? "ssh"
      : provider.apiBase && provider.provider === "openai"
        ? "openai-compatible"
        : provider.provider;
    kind.dispatchEvent(new Event("change"));
    const displayModels = providerModelNames(provider).map((name) =>
      name.replace(/,/g, " "),
    );
    editingModelIds = new Map(
      displayModels.map((name, index) => [name, provider.models[index]]),
    );
    byId<HTMLInputElement>("provider-models").value = ssh
      ? ""
      : displayModels.join(", ");
    renderModelOverrideRows(provider.modelOverrides);
    byId<HTMLInputElement>("provider-base").value = provider.apiBase ?? "";
    const key = byId<HTMLInputElement>("provider-key");
    key.value = "";
    key.placeholder = provider.hasKey
      ? "Leave blank to keep current key"
      : "sk-...";
    byId<HTMLInputElement>("provider-clear-key").checked = false;
    byId("provider-clear-key-label").hidden = !provider.hasKey;
    byId("provider-add-summary").textContent = `Edit ${scrubPlaceholderAliases(provider.title)}`;
    byId<HTMLDetailsElement>("provider-add").open = true;
    byId("provider-add").scrollIntoView({ block: "nearest" });
  }

  async function renderProviders(duplicateCleanupDone = false) {
    const info = await deps.desktop.settings();
    if (!duplicateCleanupDone && info.duplicateLocalProviderIds?.length) {
      let removed = false;
      for (const id of info.duplicateLocalProviderIds) {
        const result = await deps.desktop.removeProvider(id).catch(() => null);
        removed = removed || Boolean(result?.removed);
      }
      if (removed) return renderProviders(true);
    }
    const sshHosts = await deps.desktop.sshHosts().catch(() => null);
    if (sshHosts) {
      const stale = info.providers.filter((provider) => {
        const legacy =
          provider.models.some(isPlaceholderModelAlias) ||
          /\bfleet[-_ ]?[a-z0-9]+\b/i.test(provider.title);
        const replaced =
          legacy &&
          info.providers.some(
            (other) =>
              other !== provider &&
              other.origin === provider.origin &&
              other.originName === provider.originName &&
              other.apiBase === provider.apiBase &&
              other.models.length &&
              !other.models.some(isPlaceholderModelAlias),
          );
        const endpointMatches = (host: (typeof sshHosts)[number]) =>
          [host.inferenceUrl, host.ollamaUrl].some(
            (url) =>
              url &&
              (url.replace(/\/+$/, "") ===
                provider.apiBase?.replace(/\/+$/, "") ||
                url.replace(/\/+$/, "") ===
                  provider.apiBase?.replace(/\/v1\/?$/, "")),
          );
        return (
          replaced ||
          (provider.origin === "ssh" &&
            !sshHosts.some(
              (host) =>
                host.connected &&
                (host.host === provider.originName || endpointMatches(host)) &&
                (!host.inferenceUrl && !host.ollamaUrl || endpointMatches(host)),
            ))
        );
      });
      if (stale.length) {
        for (const provider of stale) await deps.desktop.removeProvider(provider.id);
        return renderProviders();
      }
    }
    const devices = new Map<string, typeof info.providers>();
    for (const provider of info.providers) {
      if (provider.origin !== "ssh") continue;
      const device = provider.originName || "SSH";
      devices.set(device, [...(devices.get(device) ?? []), provider]);
    }
    const deviceCards = [...devices.entries()].map(([device, models]) => {
      const machine = sshHosts?.find((host) => {
        const endpoint = (url?: string) =>
          url?.replace(/\/v1\/?$/, "").replace(/\/+$/, "");
        return (
          host.host === device ||
          host.displayName === device ||
          [host.inferenceUrl, host.ollamaUrl].some(
            (url) =>
              url &&
              models.some((model) => endpoint(url) === endpoint(model.apiBase)),
          )
        );
      });
      const connected = Boolean(machine?.connected);
      const deviceLabel = machine?.displayName ?? deviceDisplayName(device);
      const row = element("div", `provider ssh-server pc-row ${connected ? "connected" : "disconnected"}`);
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", `PC ${deviceLabel}, SSH ${connected ? "connected" : "disconnected, no models"}`);
      row.title = row.getAttribute("aria-label") ?? "";
      row.dataset.deviceTone = connected ? "connected" : "disconnected";
      const text = element("div", "provider-text");
      text.append(
        element("span", "provider-name", deviceLabel),
        element(
          "span",
          "muted server-subline",
          connected
            ? `SSH connected · ${models.reduce((n, m) => n + m.models.length, 0)} models`
            : "SSH disconnected · 0 models",
        ),
      );
      const status = element("span", "server-status");
      const dot = element("span", "dot");
      dot.style.background = connected ? "var(--success)" : "var(--faint)";
      status.append(
        dot,
        element("span", "", connected ? "Connected" : "Disconnected"),
      );
      const toggle = element(
        "button",
        "button secondary small",
        connected ? "Disconnect" : "Connect",
      );
      toggle.onclick = async () => {
        toggle.disabled = true;
        const subline = text.querySelector(".server-subline");
        if (subline) {
          subline.textContent = connected
            ? "SSH disconnecting"
            : "SSH connecting";
        }
        toggle.textContent = connected ? "Disconnecting" : "Connecting";
        const result = await toggleSshMachine(deps.desktop, {
          host: machine?.host ?? device,
          label: deviceLabel,
          connected,
          user: machine?.user,
          sshPort: machine?.sshPort,
          provider: machine?.provider,
          remotePort: machine?.remotePort,
        }).catch((error) => {
          if (subline) {
            subline.textContent = scrubPlaceholderAliases(
              String((error as Error)?.message ?? error),
            );
          }
          toggle.disabled = false;
          toggle.textContent = connected ? "Disconnect" : "Connect";
          return null;
        });
        if (!result) return;
        if (result.approvalUrl) {
          if (subline) {
            subline.textContent = `Tailscale check approval needed for ${deviceLabel}: `;
            const link = element("a", "", result.approvalUrl);
            link.href = result.approvalUrl;
            link.target = "_blank";
            link.rel = "noreferrer";
            subline.append(link, " Approve it, then click Connect again.");
          }
          toggle.disabled = false;
          toggle.textContent = "Connect";
          return;
        }
        if (!result.connected) {
          for (const model of models) await deps.desktop.removeProvider(model.id);
        }
        await renderProviders();
      };
      const remove = element("button", "button secondary small", "Remove");
      remove.onclick = async () => {
        for (const model of models) await deps.desktop.removeProvider(model.id);
        await renderProviders();
      };
      toggle.setAttribute("aria-label", `${connected ? "Disconnect" : "Connect"} ${deviceLabel}`);
      toggle.title = toggle.getAttribute("aria-label") ?? "";
      row.append(pcIcon(), text, status, toggle, remove);
      return [
        row,
        ...(connected
          ? modelDisplayNames(
              models.flatMap((provider) =>
                provider.models.map((model) =>
                  providerModelIdentity(provider, model, deviceLabel),
                ),
              ),
            ).map((name) => modelRowEl(name, deviceLabel))
          : []),
      ];
    }).flat();
    const list = byId("provider-list");
    const seenGroups = new Set<string>();
    list.replaceChildren(
      ...deviceCards,
      ...info.providers
        .filter((provider) => provider.origin !== "ssh")
        .flatMap((provider) => {
          const { ssh, sshStatus } = provider;
          const ownModels = providerModelNames(provider);
          const displayModels = ownModels.length
            ? ownModels
            : provider.local && info.localInference?.models?.length
              ? modelDisplayNames(
                  info.localInference.models.map((model) => ({
                    ...info.localInference?.modelInfo?.[model],
                    id: model,
                    device: "This PC",
                    providerLabel:
                      providerLabels[info.localInference?.provider ?? ""] ??
                      info.localInference?.provider,
                  })),
                )
              : ownModels;
          const row = element("div", ssh ? "provider ssh-server" : "provider");
          const text = element("div", "provider-text");
          text.append(
            element(
              "span",
              "provider-name",
              dedupeLocalTitle(
                provider.title &&
                  !["OpenAI", "Custom provider"].includes(provider.title)
                  ? provider.title
                  : (providerLabels[
                      provider.apiBase && provider.provider === "openai"
                        ? "openai-compatible"
                        : provider.provider
                    ] ?? provider.title),
                providerLabels[provider.provider] ?? provider.provider,
              ),
            ),
            element("span", "muted", displayModels.join(", ")),
          );
          const key = element("span", "", "");
          const edit = element("button", "button secondary small", "Edit");
          edit.onclick = () => startEditProvider(provider);
          const test = element("button", "button secondary small", "Test");
          const remove = element("button", "button secondary small", "Remove");
          remove.onclick = async () => {
            // Removing deletes the stored key from the keychain (main).
            await deps.desktop.removeProvider(provider.id);
            if (editingProvider?.id === provider.id) {
              resetProviderForm();
              byId<HTMLDetailsElement>("provider-add").open = false;
            }
            await renderProviders();
          };
          let host = providerLabels[provider.provider] ?? provider.provider;
          try {
            if (provider.apiBase) {
              host = new URL(provider.apiBase).host;
            }
          } catch {
            host = provider.apiBase ?? host;
          }
          const subline = text.lastElementChild as HTMLElement;
          subline.className = "muted server-subline";
          const effectiveHasKey =
            provider.hasKey ||
            Boolean(provider.local && info.localInference?.hasKey);
          subline.textContent =
            provider.provider === "ollama" || provider.provider === "llamarack"
              ? `${formatEndpointDisplay(provider.apiBase) || host} · ${displayModels.join(", ") || "autodetect models"}`
              : `${host} · ${displayModels.join(", ")} · ${
                  provider.hasKey
                    ? info.canStoreKeys
                      ? "key in system keychain"
                      : "key this session only"
                    : "no key"
                }`;
          const status = element("span", "server-status");
          const dot = element("span", "dot");
          // Cloud rows are not probed until Test is pressed: no fake green.
          dot.style.background = "var(--faint)";
          key.textContent =
            provider.provider === "ollama" || provider.provider === "llamarack"
              ? "Checking…"
              : effectiveHasKey
                ? "Not tested"
                : "No key";
          status.append(dot, key);
          test.onclick = async () => {
            test.disabled = true;
            key.textContent = "Testing…";
            try {
              const result = await deps.desktop.testProvider(provider.id);
              dot.style.background = result.ok
                ? "var(--success)"
                : "var(--error)";
              key.textContent = scrubPlaceholderAliases(result.detail);
            } catch (error) {
              dot.style.background = "var(--error)";
              key.textContent = scrubPlaceholderAliases(String(error));
            } finally {
              test.disabled = false;
            }
          };
          const kind =
            ssh || provider.origin === "ssh"
              ? "ssh"
              : provider.local
                ? "local"
                : modelLocation(
                    provider.provider,
                    provider.apiBase,
                    info.ollamaUrl,
                  ).kind;
          if (ssh) {
            const port = sshStatus?.port ?? ssh.localPort;
            subline.textContent =
              ssh.mode === "existing"
                ? `Existing tunnel · 127.0.0.1:${port}`
                : `${ssh.startOllama ? "Start Ollama" : "Tunnel only"} · ${port ? `127.0.0.1:${port}` : "Automatic"} → ${deviceDisplayName(ssh.host)}:${ssh.remotePort}`;
            key.textContent = sshStatusDetail(sshStatus);
            status.setAttribute("role", "status");
            dot.style.background =
              sshStatus?.state === "connected"
                ? "var(--success)"
                : sshStatus?.state === "connecting"
                  ? "var(--warning)"
                  : sshStatus
                    ? "var(--error)"
                    : "var(--faint)";
            test.disabled = !sshStatus?.port || sshStatus.state === "connecting";
          } else if (provider.provider === "ollama") {
            void deps.desktop.ollamaStatus(provider.apiBase).then((result) => {
              status.classList.toggle("off", result.models === null);
              dot.style.background =
                result.models === null ? "var(--error)" : "var(--success)";
              key.textContent =
                result.models === null
                  ? "Offline"
                  : `Connected · ${result.models.length} model${result.models.length === 1 ? "" : "s"}`;
            });
          } else if (provider.provider === "llamarack") {
            void deps.desktop
              .testProvider(provider.id)
              .then((result) => {
                status.classList.toggle("off", !result.ok);
                dot.style.background = result.ok
                  ? "var(--success)"
                  : "var(--error)";
                key.textContent = scrubPlaceholderAliases(result.detail);
              })
              .catch((error) => {
                status.classList.add("off");
                dot.style.background = "var(--error)";
                key.textContent = scrubPlaceholderAliases(
                  String((error as Error)?.message ?? error),
                );
              });
          }
          subline.title = subline.textContent ?? "";
          const isPc = Boolean(ssh);
          if (isPc) {
            row.className = `provider ssh-server pc-row ${sshStatus?.state === "connected" ? "connected" : sshStatus?.state === "offline" || sshStatus?.state === "failed" ? "offline" : "disconnected"}`;
            row.setAttribute("role", "group");
            row.setAttribute("aria-label", `PC ${scrubPlaceholderAliases(provider.title)}, SSH ${sshStatus?.state ?? "disconnected, no models"}`);
            row.title = row.getAttribute("aria-label") ?? "";
            row.append(pcIcon(), text);
          } else {
            row.classList.add("model-row");
            row.setAttribute("aria-label", `Model ${displayModels.join(", ") || "autodetect models"} on ${kind === "cloud" || kind === "remote" ? "Cloud" : "This PC"}`);
            row.title = row.getAttribute("aria-label") ?? "";
            row.append(modelIcon(), text);
          }
          if (!ssh) row.append(status);
          if (ssh) {
            const running = sshToggleLabel(sshStatus) === "Disconnect";
            const toggle = element(
              "button",
              "button secondary small",
              sshToggleLabel(sshStatus),
            );
            toggle.onclick = async () => {
              toggle.disabled = true;
              toggle.textContent = running ? "Disconnecting" : "Connecting";
              try {
                await deps.desktop.setSshConnected(provider.id, !running);
              } catch (error) {
                status.textContent = scrubPlaceholderAliases(
                  String((error as Error)?.message ?? error),
                );
                toggle.disabled = false;
                toggle.textContent = sshToggleLabel(sshStatus);
                return;
              }
              await renderProviders();
            };
            row.append(toggle);
          }
          row.append(test, edit, remove);
          if (ssh) row.append(status);
          const group = ssh ? "" : kind === "cloud" || kind === "remote" ? "cloud" : "local";
          if (group && !seenGroups.has(group)) {
            seenGroups.add(group);
            return [
              group === "cloud"
                ? pcRowEl("Cloud", "Hosted models", "cloud")
                : pcRowEl("This PC", "Local", "local"),
              row,
            ];
          }
          return [row];
        }),
    );
    const sshBox = byId("ssh-hosts");
    const unregisteredHosts = (sshHosts ?? [])
      .filter((host) => !devices.has(host.host))
      .sort(
        (a, b) =>
          Number(b.source === "saved") - Number(a.source === "saved") ||
          a.host.localeCompare(b.host),
      );
    sshBox.replaceChildren(
      ...(unregisteredHosts.length
        ? [
            element(
              "p",
              "hint",
              "SSH machines from your SSH config and saved machines. Disconnected machines publish no models. Connect tunnels the remote LlamaRack / llama.cpp inference server on loopback only. Add a machine with SSH machine above.",
            ),
            ...unregisteredHosts.flatMap((sshHost) => {
              const hostLabel =
                sshHost.displayName ?? deviceDisplayName(sshHost.host);
              const row = element("div", `provider ssh-server pc-row ${sshHost.connected ? "connected" : "disconnected"}`);
              row.setAttribute("role", "group");
              row.setAttribute("aria-label", `PC ${hostLabel}, SSH ${sshHost.connected ? "connected" : "disconnected, no models"}`);
              row.title = row.getAttribute("aria-label") ?? "";
              row.dataset.deviceTone = sshHost.connected ? "connected" : "disconnected";
              const label = element(
                "span",
                "",
                sshHost.connected
                  ? `${hostLabel} · SSH connected · ${sshHost.models.length} models`
                  : `${hostLabel} · SSH disconnected · 0 models`,
              );
              const toggle = element(
                "button",
                "button secondary small",
                sshHost.connected ? "Disconnect" : "Connect",
              );
              toggle.onclick = async () => {
                toggle.disabled = true;
                toggle.textContent = sshHost.connected
                  ? "Disconnecting"
                  : "Connecting";
                label.textContent = `${hostLabel} · SSH ${sshHost.connected ? "disconnecting" : "connecting"} · ${providerLabels[sshHost.provider ?? ""] ?? sshHost.provider ?? "model server"} port ${sshHost.remotePort ?? 8888}`;
                const result = await toggleSshMachine(deps.desktop, {
                  host: sshHost.host,
                  label: hostLabel,
                  connected: sshHost.connected,
                  user: sshHost.user,
                  sshPort: sshHost.sshPort,
                  provider: sshHost.provider,
                  remotePort: sshHost.remotePort,
                }).catch((error) => {
                  label.textContent = `${hostLabel} · ${scrubPlaceholderAliases(String((error as Error)?.message ?? error))}`;
                  toggle.disabled = false;
                  toggle.textContent = sshHost.connected
                    ? "Disconnect"
                    : "Connect";
                  return null;
                });
                if (!result) return;
                if (result.approvalUrl) {
                  label.textContent = `Tailscale check approval needed for ${hostLabel}: `;
                  const link = element("a", "", result.approvalUrl);
                  link.href = result.approvalUrl;
                  link.target = "_blank";
                  link.rel = "noreferrer";
                  label.append(link, " Approve it, then click Connect again.");
                  toggle.disabled = false;
                  toggle.textContent = "Connect";
                  return;
                }
                await renderProviders();
              };
              toggle.setAttribute("aria-label", `${sshHost.connected ? "Disconnect" : "Connect"} ${hostLabel}`);
              toggle.title = toggle.getAttribute("aria-label") ?? "";
              row.append(pcIcon(), label, toggle);
              return [
                row,
                ...(sshHost.connected
                  ? modelDisplayNames(
                      sshHost.models.map((name: string) => ({
                        ...sshHost.modelInfo?.[name],
                        id: name,
                        device: hostLabel,
                        providerLabel:
                          providerLabels[sshHost.provider ?? ""] ??
                          sshHost.provider,
                      })),
                    ).map((name) => modelRowEl(name, hostLabel))
                  : []),
              ];
            }),
          ]
        : []),
    );
    const note = byId("config-note");
    note.hidden = info.canStoreKeys;
    note.classList.remove("note-info");
    note.replaceChildren();
    if (!info.canStoreKeys) {
      note.append(
        element(
          "span",
          "",
          "No system keychain is available, so persistence is disabled: " +
            "keys are kept for this session only, or supplied via " +
            "environment variables. No plaintext fallback is written.",
        ),
      );
    }
    await renderPlaintextSecrets(info.canStoreKeys);
    // Providers persist in app settings, the source of truth.
    byId<HTMLDetailsElement>("provider-add").hidden = false;
    existingLegacyOllama =
      info.providers.some((provider) => provider.provider === "ollama") ||
      Boolean(info.ollamaUrl) ||
      byId<HTMLSelectElement>("provider-kind").value === "ollama";
    syncLegacyOllamaUi(existingLegacyOllama);
    const addServer = byId<HTMLButtonElement>("server-add");
    addServer.disabled = false;
    addServer.title = "";
    const addSsh = byId<HTMLButtonElement>("server-ssh");
    addSsh.disabled = false;
    addSsh.title = "SSH servers are stored in app settings";
    return info;
  }

  /**
   * Legacy plaintext secrets (.env), listed per
   * item with hasKey only. Migration is explicit per item and never
   * automatic; declining leaves the item listed with this warning.
   */
  async function renderPlaintextSecrets(canStoreKeys: boolean) {
    const box = byId("plaintext-secrets");
    let items: PlaintextSecretInfo[] = [];
    try {
      items = await deps.desktop.listPlaintextSecrets();
    } catch {
      items = [];
    }
    box.hidden = items.length === 0;
    box.replaceChildren();
    if (!items.length) {
      return;
    }
    box.append(
      element("span", "note-title", "Plaintext API keys found"),
      element(
        "span",
        "note-body",
        canStoreKeys
          ? "Migrate each one into the system keychain; app settings keep " +
              "only a secret reference and the plaintext will be removed. " +
              "Nothing is migrated automatically."
          : "OS encryption is unavailable, so migration is disabled and " +
              "the keys stay where they are. Unlock or enable your system " +
              "keychain (GNOME Keyring or KWallet), restart Continue, and " +
              "migrate from here. No plaintext fallback is written.",
      ),
    );
    const status = element("span", "error-text");
    status.hidden = true;
    for (const item of items) {
      const row = element("div", "provider");
      const text = element("div", "provider-text");
      const name = element("span", "provider-name", item.label);
      name.title = item.label;
      const ref = element(
        "span",
        "muted",
        item.secretRef + (item.replacesExisting ? " (replaces stored key)" : ""),
      );
      ref.title = ref.textContent ?? "";
      text.append(name, ref);
      const migrate = element(
        "button",
        "button secondary small",
        "Migrate to keychain",
      );
      migrate.disabled = !canStoreKeys;
      if (!canStoreKeys) {
        migrate.title = "OS encryption is unavailable";
      }
      migrate.onclick = async () => {
        migrate.disabled = true;
        migrate.textContent = "Migrating...";
        status.hidden = true;
        try {
          const result = await deps.desktop.migratePlaintextSecret(item.id);
          if (result.ok) {
            await renderProviders();
            return;
          }
          // One clear message, reused on retry, never stacked.
          status.textContent = result.message;
          status.hidden = false;
        } catch {
          status.textContent =
            "Migration failed unexpectedly; the key was left where it " +
            "is. Retrying is safe.";
          status.hidden = false;
        }
        migrate.disabled = !canStoreKeys;
        migrate.textContent = "Migrate to keychain";
      };
      row.append(text, migrate);
      box.append(row);
    }
    box.append(status);
  }

  async function openSettings(
    button = settingsButtons.find((item) => item.dataset.section === "models")!,
    fromChat = false,
  ) {
    if (settings.hidden) {
      settingsOpener =
        !fromChat &&
        document.hasFocus() &&
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setOverlay(settings);
    }
    // Chat-dependent controls are dead without an open folder; say so
    // instead of silently dropping the change.
    const chatReady = Boolean(modelState);
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      "#settings-nav [data-config-tab]",
    )) {
      button.disabled = !deps.getActiveProjectId();
      button.title = deps.getActiveProjectId()
        ? ""
        : "Open a folder to configure this feature";
    }
    for (const select of document.querySelectorAll<HTMLSelectElement>(
      ".task-models select, #config-profile",
    )) {
      select.disabled = !chatReady;
      select.title = chatReady ? "" : "Open a folder to choose models";
    }
    byId<HTMLButtonElement>("auto-compact").disabled = !chatReady;
    byId<HTMLInputElement>("compact-threshold").disabled = !chatReady;
    showSettingsSection(button, fromChat);
    if (!fromChat) {
      deps.desktop.sendToChat("desktop/focusSettings", "navigation");
      button.focus();
    }
    renderSettingsState();
    const info = await renderProviders();
    if (info.ollamaUrl) {
      byId<HTMLInputElement>("ollama-url").value = info.ollamaUrl;
    }
    byId("ollama-result").replaceChildren();
    byId("settings-config-path").textContent = info.configPath;
    renderSavedLine();
  }

  function renderSavedLine() {
    const configPath = byId("settings-config-path").textContent!;
    byId("settings-saved").dataset.state = modelState?.save ?? "saved";
    byId("settings-saved-text").textContent = savedLine(
      modelState?.save,
      configPath,
    );
  }

  function showOllamaResult(result: { url: string; models: string[] | null }) {
    const box = byId("ollama-result");
    box.className = `result ${result.models ? "ok" : "off"}`;
    box.textContent = result.models
      ? `Reached ${result.url}: ${result.models.length} model${result.models.length === 1 ? "" : "s"} (${modelDisplayNames(result.models.slice(0, 4).map((id) => ({ id }))).join(", ")}${result.models.length > 4 ? ", ..." : ""})`
      : `Nothing answers at ${result.url}.`;
  }

  const ollamaParallelGate = new OllamaParallelLoadGate();
  const ollamaParallelSaveGate = new OllamaParallelSaveGate();
  let ollamaParallelWired = false;
  let ollamaParallelDirty = false;
  let ollamaParallelLoadedScope: string | null = null;

  function ollamaParallelScope() {
    return byId<HTMLInputElement>("ollama-parallel-scope").value.trim() || "local";
  }

  function readOllamaParallelSettings() {
    return validateOllamaParallelSettings({
      scope: ollamaParallelScope(),
      parallelSlots: Number(byId<HTMLInputElement>("ollama-parallel-slots").value),
      maxLoadedModels: Number(byId<HTMLInputElement>("ollama-max-loaded").value),
      contextWarningTokens: Number(byId<HTMLInputElement>("ollama-ctx-warning").value),
    });
  }

  function setOllamaParallelSaving(saving: boolean) {
    for (const id of [
      "ollama-parallel-scope",
      "ollama-parallel-slots",
      "ollama-max-loaded",
      "ollama-ctx-warning",
    ]) {
      byId<HTMLInputElement>(id).disabled = saving;
    }
    const button = byId<HTMLButtonElement>("ollama-parallel-save");
    button.disabled = saving;
    button.textContent = saving ? "Saving..." : "Save, Manual Restart Required";
  }

  function wireOllamaParallel() {
    if (ollamaParallelWired) return;
    const form = byId<HTMLFormElement>("ollama-parallel-form");
    const scope = byId<HTMLInputElement>("ollama-parallel-scope");
    const inputs = ["ollama-parallel-slots", "ollama-max-loaded", "ollama-ctx-warning"]
      .map((id) => byId<HTMLInputElement>(id));
    byId<HTMLButtonElement>("ollama-parallel-save");
    byId("ollama-parallel-status");
    form.onsubmit = async (event) => {
      event.preventDefault();
      await saveOllamaParallel();
    };
    for (const input of inputs) {
      input.oninput = () => { ollamaParallelDirty = true; };
    }
    scope.onchange = () => {
      if (ollamaParallelSaveGate.saving) return;
      if (ollamaParallelDirty && ollamaParallelLoadedScope &&
          ollamaParallelScope() !== ollamaParallelLoadedScope) {
        const box = byId("ollama-parallel-status");
        box.className = "result off";
        box.textContent =
          `Unsaved Ollama parallel edits for ${ollamaParallelLoadedScope}. ` +
          "Save them or restore that scope before loading another scope.";
        return;
      }
      void loadOllamaParallel();
    };
    ollamaParallelWired = true;
  }

  async function loadOllamaParallel() {
    if (ollamaParallelDirty || ollamaParallelSaveGate.saving) return;
    const scope = ollamaParallelScope();
    const token = ollamaParallelGate.begin(scope);
    const box = byId("ollama-parallel-status");
    try {
      const result = await deps.desktop.ollamaParallel(scope);
      if (!ollamaParallelResultMatches(result, scope)) {
        throw new Error(`backend returned scope ${result.scope}`);
      }
      if (!ollamaParallelGate.current(token, scope, ollamaParallelScope(), ollamaParallelDirty)) return;
      byId<HTMLInputElement>("ollama-parallel-slots").value = String(result.settings.parallelSlots);
      byId<HTMLInputElement>("ollama-max-loaded").value = String(result.settings.maxLoadedModels);
      byId<HTMLInputElement>("ollama-ctx-warning").value = String(result.settings.contextWarningTokens);
      ollamaParallelLoadedScope = scope;
      ollamaParallelDirty = false;
      box.className = `result ${result.health?.ok ? "ok" : "off"}`;
      box.textContent = ollamaParallelLoadStatus(result);
    } catch (error) {
      if (!ollamaParallelGate.current(token, scope, ollamaParallelScope(), ollamaParallelDirty)) return;
      box.className = "result off";
      box.textContent = ollamaParallelErrorStatus("load", scope, error);
    }
  }

  async function saveOllamaParallel() {
    const box = byId("ollama-parallel-status");
    let settings;
    try {
      settings = readOllamaParallelSettings();
    } catch (error) {
      box.className = "result off";
      box.textContent = ollamaParallelErrorStatus("save", ollamaParallelScope(), error);
      return;
    }
    const token = ollamaParallelSaveGate.begin(settings);
    if (token === null) {
      box.className = "result off";
      box.textContent = "Ollama parallel settings are already saving. Ollama was not restarted.";
      return;
    }
    setOllamaParallelSaving(true);
    let finished = false;
    try {
      const result = await deps.desktop.saveOllamaParallel(settings);
      if (!ollamaParallelResultMatches(result, settings.scope)) {
        throw new Error(`backend returned scope ${result.scope}`);
      }
      const unchanged = ollamaParallelSaveGate.finish(token, readOllamaParallelSettings());
      finished = true;
      ollamaParallelLoadedScope = settings.scope;
      ollamaParallelDirty = !unchanged;
      box.className = `result ${result.health?.ok ? "ok" : "off"}`;
      box.textContent = ollamaParallelSaveStatus(result) +
        (unchanged ? "" : " Newer edits are unsaved.");
      try {
        await refreshWelcomeModels();
      } catch (error) {
        box.className = "result off";
        box.textContent += ` Status refresh failed: ${String((error as Error)?.message ?? error).replace(/^(Error:\s*)+/, "")}.`;
      }
    } catch (error) {
      ollamaParallelDirty = true;
      box.className = "result off";
      box.textContent = ollamaParallelErrorStatus("save", settings.scope, error);
    } finally {
      if (!finished) {
        try { ollamaParallelSaveGate.finish(token, readOllamaParallelSettings()); }
        catch { ollamaParallelSaveGate.finish(token, settings); }
      }
      setOllamaParallelSaving(false);
    }
  }

  function wireSettings() {
    const legacyToggle = byId<HTMLInputElement>("legacy-ollama-enabled");
    legacyToggle.checked = legacyOllamaEnabled();
    legacyToggle.onchange = () => {
      try {
        localStorage.setItem(LEGACY_OLLAMA_STORAGE_KEY, String(legacyToggle.checked));
      } catch {}
      if (!legacyToggle.checked && !existingLegacyOllama) {
        const kindSelect = byId<HTMLSelectElement>("provider-kind");
        if (kindSelect.value === "ollama") {
          kindSelect.value = "llamarack";
          kindSelect.dispatchEvent(new Event("change"));
        }
        const modeSelect = byId<HTMLSelectElement>("ssh-mode");
        if (modeSelect.value === "start") modeSelect.value = "managed";
      }
      syncLegacyOllamaUi(existingLegacyOllama);
    };
    syncLegacyOllamaUi(existingLegacyOllama);
    deps.desktop.onSshStatus(() => {
      void syncSshApprovalNotices();
      if (!byId("settings").hidden) void renderProviders();
    });
    const urlInput = byId<HTMLInputElement>("ollama-url");
    byId("ollama-test").onclick = async () =>
      showOllamaResult(await deps.desktop.ollamaStatus(urlInput.value));
    byId<HTMLFormElement>("ollama-form").onsubmit = async (event) => {
      event.preventDefault();
      const result = await deps.desktop.ollamaStatus(urlInput.value);
      showOllamaResult(result);
      try {
        await deps.desktop.setOllama(urlInput.value);
      } catch (error) {
        byId("ollama-result").className = "result off";
        byId("ollama-result").textContent = String(error);
        return;
      }
      await refreshWelcomeModels();
      await renderProviders();
    };
    const kind = byId<HTMLSelectElement>("provider-kind");
    const base = byId<HTMLInputElement>("provider-base");
    const models = byId<HTMLInputElement>("provider-models");
    const form = byId<HTMLFormElement>("provider-form");
    const fields = byId<HTMLFieldSetElement>("ssh-fields");
    const managed = byId<HTMLFieldSetElement>("ssh-managed");
    const mode = byId<HTMLSelectElement>("ssh-mode");
    const portMode = byId<HTMLSelectElement>("ssh-port-mode");
    const local = byId<HTMLInputElement>("ssh-local");
    const remote = byId<HTMLInputElement>("ssh-remote");
    const host = byId<HTMLInputElement>("ssh-host");
    const sshPort = byId<HTMLInputElement>("ssh-port");
    const saveOnly = byId<HTMLButtonElement>("ssh-save");
    const buttons = form.querySelectorAll<HTMLButtonElement>("[data-connection]");
    const syncSsh = () => {
      const existing = mode.value === "existing";
      const start = mode.value === "start";
      const auto = !existing && portMode.value === "auto";
      managed.disabled = managed.hidden = existing;
      byId("ssh-auth").hidden = existing;
      local.disabled = byId("ssh-local-label").hidden = auto;
      saveOnly.hidden = existing || fields.disabled;
      byId<HTMLInputElement>("ssh-name").placeholder = existing
        ? "Defaults to local port"
        : "Defaults to SSH host";
      if (!fields.disabled) {
        byId("provider-submit").textContent = start
          ? "Save & start Ollama (legacy)"
          : "Save & connect";
      }
      const localRoute = auto
        ? "Automatic · free local port"
        : `127.0.0.1:${local.value || "port"}`;
      const conflict = !auto && local.valueAsNumber === 11434;
      local.setCustomValidity(
        conflict ? "Port 11434 is reserved for local Ollama." : "",
      );
      byId("ssh-route").textContent = conflict
        ? "Port 11434 is reserved for local Ollama. Choose another port."
        : existing
          ? `${localRoute} · Start and stop this tunnel yourself.`
          : `${localRoute} → ${host.value.trim() || "SSH host"}:${remote.value || "port"}` +
            (start
              ? " · Legacy explicit: runs ollama serve on the remote machine for this SSH session."
              : "");
    };
    fields.oninput = syncSsh;
    saveOnly.onclick = () => form.requestSubmit();
    const readSsh = (): SshConnection => {
      if (mode.value === "existing")
        return { mode: "existing", localPort: local.valueAsNumber };
      const target = host.value.trim();
      const at = target.indexOf("@");
      return {
        mode: "managed",
        host: target.slice(at + 1),
        user: at < 0 ? undefined : target.slice(0, at),
        sshPort: sshPort.value ? sshPort.valueAsNumber : undefined,
        remotePort: remote.valueAsNumber,
        localPort: local.disabled ? undefined : local.valueAsNumber,
        autoConnect: false,
        provider: mode.value === "start" ? "ollama" : "llamarack",
        startOllama: mode.value === "start",
      };
    };
    const syncKind = () => {
      const ssh = kind.value === "ssh";
      const localServer =
        kind.value === "ollama" || kind.value === "llamarack" || ssh;
      const connection = ssh ? "ssh" : localServer ? "local" : "cloud";
      for (const button of buttons) {
        const selected = button.dataset.connection === connection;
        button.setAttribute("aria-pressed", String(selected));
        button.disabled = Boolean(editingProvider) && !selected;
      }
      byId("provider-kind-label").hidden = ssh;
      byId("provider-key-label").hidden = byId("provider-base-label").hidden =
        ssh;
      byId("provider-models-label").hidden = ssh;
      if (ssh) models.value = "";
      fields.disabled = fields.hidden = !ssh;
      syncSsh();
      if (!ssh)
        byId("provider-submit").textContent = editingProvider
          ? "Save changes"
          : "Connect";
      models.placeholder =
        modelPlaceholders[kind.value] ?? modelPlaceholders["openai-compatible"];
      base.required =
        kind.value === "ollama" || kind.value === "openai-compatible";
      base.placeholder =
        kind.value === "llamarack"
          ? "Leave empty for the backend local LlamaRack / llama.cpp server"
          : kind.value === "ollama"
            ? "Backend-reachable Ollama endpoint, e.g. http://host:11434"
            : "https://api.example.com/v1";
      byId<HTMLInputElement>("provider-key").placeholder =
        kind.value === "llamarack"
          ? "Leave blank to use the backend secret if configured"
          : "sk-...";
      byId("provider-base-label").querySelector(".muted")!.textContent =
        kind.value === "llamarack"
          ? "optional, backend local server if empty"
          : base.required
            ? "required"
            : "optional";
      byId("provider-models-label").querySelector(".muted")!.textContent =
        localServer ? "optional, comma separated" : "comma separated";
      syncLegacyOllamaUi(kind.value === "ollama");
    };
    for (const button of buttons) {
      const connection = button.dataset.connection as keyof typeof modelIcons;
      button.insertAdjacentHTML("afterbegin", modelIcons[connection]);
      button.onclick = () => {
        if (button.getAttribute("aria-pressed") === "true") return;
        kind.value =
          connection === "local"
            ? "llamarack"
            : connection === "ssh"
              ? "ssh"
              : "openai";
        base.value =
          models.value =
          byId<HTMLInputElement>("provider-key").value =
            "";
        byId("provider-error").textContent = "";
        clearModelOverrideRows();
        renderModelOverrideRows();
        syncKind();
      };
    }
    kind.onchange = syncKind;
    models.oninput = () => renderModelOverrideRows();
    resetProviderForm();
    byId("provider-cancel-edit").onclick = () => {
      resetProviderForm();
      byId<HTMLDetailsElement>("provider-add").open = false;
    };
    byId<HTMLInputElement>("provider-clear-key").onchange = (event) => {
      const clear = (event.target as HTMLInputElement).checked;
      const keyInput = byId<HTMLInputElement>("provider-key");
      keyInput.disabled = clear;
      if (clear) keyInput.value = "";
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      const error = byId("provider-error");
      error.textContent = "";
      let saveResult: { warning?: string } = {};
      try {
        const ssh = kind.value === "ssh" ? readSsh() : undefined;
        saveResult = await deps.desktop.saveProvider({
          ...(editingProvider ? { id: editingProvider.id } : {}),
          provider: ssh
            ? (ssh.mode === "managed" ? (ssh.provider ?? "llamarack") : "llamarack")
            : kind.value === "openai-compatible"
              ? "openai"
              : kind.value,
          title: ssh
            ? byId<HTMLInputElement>("ssh-name").value.trim() ||
              (ssh.mode === "managed" ? ssh.host : `Tunnel ${ssh.localPort}`)
            : (editingProvider?.title ?? providerLabels[kind.value]),
          ssh,
          connect: event.submitter !== null,
          models: ssh
            ? []
            : models.value
                .split(",")
                .map((m: string) => editingModelIds.get(m.trim()) ?? m.trim()),
          modelInfo: editingProvider?.modelInfo,
          modelOverrides: readModelOverrides() ?? {},
          apiKey: ssh ? undefined : byId<HTMLInputElement>("provider-key").value,
          apiBase: ssh ? undefined : base.value,
          clearKey: byId<HTMLInputElement>("provider-clear-key").checked,
        });
      } catch (e) {
        error.textContent = String(e).replace(
          /^Error: (Error invoking remote method '[^']+': )?(Error: )?/,
          "",
        );
        return;
      }
      resetProviderForm();
      byId<HTMLDetailsElement>("provider-add").open = false;
      await renderProviders();
      if (saveResult.warning) {
        error.textContent = saveResult.warning;
      }
    };
  }

  type SidebarPanel = "explorer" | "git";

  return {
    openSettings,
    wireSettings,
    wireSettingsPage,
    refreshWelcomeModels,
    renderSettingsState,
    renderSavedLine,
    resetProviderForm,
    applySettingsSearch,
    setOverlay,
    closeOverlays,
    getOverlays: () => overlays,
    isOverlayOpen: () => overlays.some((overlay) => !overlay.hidden),
    isSettingsHidden: () => settings.hidden,
    getSettingsButtons: () => settingsButtons,
    getSettingsMain: () => settingsMain,
    onModelState: (state: ModelState) => {
      modelState = state;
      renderSettingsState();
      renderSavedLine();
    },
    reconnectChannels: (projectId: string | null) => {
      settingsChannel?.close();
      settingsChannel = projectId ? connectSettings(projectId) : undefined;
      mcpNoticeChannel?.close();
      mcpNoticeStore.clear();
      renderMcpNotices();
      mcpNoticeChannel = projectId ? connectMcpNotices(projectId) : undefined;
    },
  };
}
