import type { HostApi, WorkspaceSearchResult } from "../../integration/hostApi.ts";
import type { createDiagnostics } from "../diagnostics/diagnostics.ts";
import {
  DEFAULT_EDITOR_PREFERENCES,
  type EditorPreferences,
} from "../editor/editorPreferences.ts";
import type { createEditorTabs } from "../editor/editorTabs.ts";
import type { createSettingsPanel } from "../settings/settingsPanel.ts";
import type { createWorkspace } from "../workspace/workspace.ts";
import { byId, element } from "./dom.ts";
import {
  collectWorkspaceFiles,
  filterWorkspaceFiles,
} from "../settings/searchSettings.ts";

export function filterPaletteCommands<T extends { label: string; hint?: string }>(
  commands: T[],
  query: string,
): T[] {
  return commands.filter((c) =>
    `${c.label} ${c.hint ?? ""}`.toLowerCase().includes(query.toLowerCase()),
  );
}

export interface PaletteCommand {
  label: string;
  hint?: string;
  disabled?: boolean;
  run: () => unknown;
}

export interface PaletteDeps {
  desktop: HostApi;
  commandsFor: () => Promise<PaletteCommand[]>;
  openFile: (path: string) => Promise<unknown>;
  openFileAt: (path: string, line: number) => Promise<void>;
  closeOverlays: () => void;
  setOverlay: (overlay: HTMLElement) => void;
  getActiveProjectId: () => string | null;
  resizeChat: (delta: number) => void;
}

export function createPalette(deps: PaletteDeps) {
  let paletteCommands: PaletteCommand[] = [];
  let paletteIndex = 0;
  let paletteMode: "commands" | "files" | "search" = "commands";
  let quickOpenFiles: string[] = [];
  let workspaceSearchResults: WorkspaceSearchResult[] = [];
  let workspaceSearchStatus = "Enter a search term";
  let workspaceSearchRequest = 0;
  let workspaceSearchTimer: ReturnType<typeof setTimeout> | undefined;

  function resetWorkspaceSearch() {
    workspaceSearchRequest++;
    if (workspaceSearchTimer) clearTimeout(workspaceSearchTimer);
    workspaceSearchTimer = undefined;
  }

  function renderPalette() {
    const query = byId<HTMLInputElement>("palette-input").value;
    const commands: PaletteCommand[] =
      paletteMode === "files"
        ? filterWorkspaceFiles(quickOpenFiles, query)
            .slice(0, 60)
            .map((path) => ({
              label: path,
              hint: "Open file",
              run: () => deps.openFile(path),
            }))
        : paletteMode === "search"
          ? workspaceSearchResults.map((result) => ({
              label: `${result.filepath}:${result.lineNumber}`,
              hint: result.text.trim(),
              run: () => openSearchResult(result),
            }))
          : [...paletteCommands];
    if (paletteMode === "commands" && deps.getActiveProjectId()) {
      commands.push(
        { label: "Widen Chat", run: () => deps.resizeChat(32) },
        { label: "Narrow Chat", run: () => deps.resizeChat(-32) },
      );
    }
    const matches =
      paletteMode === "files" || paletteMode === "search"
        ? commands
        : filterPaletteCommands(commands, query);
    paletteIndex = Math.min(paletteIndex, Math.max(0, matches.length - 1));
    const items = matches.map((command, index) => {
      const item = element(
        "li",
        [
          index === paletteIndex && !command.disabled ? "selected" : "",
          command.disabled ? "disabled" : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
      item.setAttribute("role", "option");
      item.setAttribute("aria-disabled", String(command.disabled === true));
      item.setAttribute(
        "aria-selected",
        String(index === paletteIndex && !command.disabled),
      );
      item.append(
        element("span", "", command.label),
        element("span", "hint", command.hint ?? ""),
      );
      item.onmousemove = () => {
        if (!command.disabled && paletteIndex !== index) {
          paletteIndex = index;
          renderPalette();
        }
      };
      item.onclick = () => runCommand(command);
      return item;
    });
    if (!matches.length && paletteMode === "search") {
      items.push(element("li", "hint", workspaceSearchStatus));
    }
    byId("palette-list").replaceChildren(...items);
    byId("palette-list").children[paletteIndex]?.scrollIntoView({
      block: "nearest",
    });
    return matches;
  }

  function runCommand(command: PaletteCommand) {
    if (command.disabled) return;
    deps.closeOverlays();
    void command.run();
  }

  async function openPalette() {
    resetWorkspaceSearch();
    paletteMode = "commands";
    paletteCommands = await deps.commandsFor();
    paletteIndex = 0;
    const input = byId<HTMLInputElement>("palette-input");
    input.placeholder = "Type a command or folder name";
    input.value = "";
    deps.setOverlay(byId("palette"));
    renderPalette();
    input.focus();
  }

  function updateWorkspaceSearch(query: string) {
    resetWorkspaceSearch();
    const request = workspaceSearchRequest;
    const projectId = deps.getActiveProjectId();
    const text = query.trim();
    workspaceSearchResults = [];
    workspaceSearchStatus = text
      ? "Searching workspace..."
      : "Enter a search term";
    renderPalette();
    if (!text || !projectId) return;

    workspaceSearchTimer = setTimeout(async () => {
      try {
        const results = await deps.desktop.searchWorkspace(text, 200);
        if (
          request !== workspaceSearchRequest ||
          projectId !== deps.getActiveProjectId() ||
          paletteMode !== "search" ||
          byId("palette").hidden
        ) {
          return;
        }
        workspaceSearchResults = results;
        workspaceSearchStatus = results.length
          ? `${results.length} matches`
          : "No matches";
      } catch (error) {
        if (
          request !== workspaceSearchRequest ||
          projectId !== deps.getActiveProjectId() ||
          paletteMode !== "search" ||
          byId("palette").hidden
        ) {
          return;
        }
        workspaceSearchStatus =
          error instanceof Error ? error.message : "Workspace search failed";
      }
      renderPalette();
    }, 180);
  }

  function openWorkspaceSearch() {
    resetWorkspaceSearch();
    paletteMode = "search";
    workspaceSearchResults = [];
    workspaceSearchStatus = "Enter a search term";
    paletteIndex = 0;
    const input = byId<HTMLInputElement>("palette-input");
    input.placeholder = "Search text in workspace files";
    input.value = "";
    deps.setOverlay(byId("palette"));
    renderPalette();
    input.focus();
  }

  async function openSearchResult(result: WorkspaceSearchResult) {
    await deps.openFileAt(result.filepath, result.lineNumber);
  }

  async function openQuickOpen() {
    if (!deps.getActiveProjectId()) return;
    resetWorkspaceSearch();
    const projectId = deps.getActiveProjectId();
    paletteMode = "files";
    quickOpenFiles = [];
    paletteIndex = 0;
    const input = byId<HTMLInputElement>("palette-input");
    input.placeholder = "Type a file name or path";
    input.value = "";
    deps.setOverlay(byId("palette"));
    byId("palette-list").replaceChildren(
      element("li", "hint", "Indexing workspace files..."),
    );
    input.focus();
    const files = await collectWorkspaceFiles((dir) => deps.desktop.list(dir));
    if (projectId !== deps.getActiveProjectId() || byId("palette").hidden) return;
    quickOpenFiles = files;
    renderPalette();
  }

  function wirePalette() {
    const input = byId<HTMLInputElement>("palette-input");
    input.oninput = () => {
      paletteIndex = 0;
      if (paletteMode === "search") updateWorkspaceSearch(input.value);
      else renderPalette();
    };
    input.onkeydown = (event) => {
      const matches = renderPalette();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        let next = paletteIndex;
        for (let i = 0; i < matches.length; i++) {
          next = (next + step + matches.length) % matches.length;
          if (!matches[next].disabled) break;
        }
        paletteIndex = next;
        renderPalette();
      } else if (event.key === "Enter" && matches[paletteIndex]) {
        runCommand(matches[paletteIndex]);
      }
    };
  }

  return {
    openPalette,
    openQuickOpen,
    openWorkspaceSearch,
    wirePalette,
    resetWorkspaceSearch,
    renderPalette,
  };
}

export interface CommandsDeps {
  desktop: HostApi;
  workspace: ReturnType<typeof createWorkspace>;
  settingsPanel: ReturnType<typeof createSettingsPanel>;
  editorTabs: ReturnType<typeof createEditorTabs>;
  diagnostics: ReturnType<typeof createDiagnostics>;
  palette: { openWorkspaceSearch: () => void; openQuickOpen: () => void };
  chatCommand: (messageType: string, data?: unknown) => void;
  toggleExplorer: () => void;
  showPanel: (panel: "problems") => void;
  togglePanel: (panel: "terminal") => void;
  persistEditorPreferences: (update: Partial<EditorPreferences>) => void;
  getEditorPreferences: () => EditorPreferences;
}

export function createCommandsFor(deps: CommandsDeps) {
  return async function commandsFor(): Promise<PaletteCommand[]> {
  const [state, recent] = await Promise.all([
    deps.desktop.projects(),
    deps.desktop.recent(),
  ]);
  const active = state.projects.find((p) => p.id === state.activeId);
  const inProject = !!active;
  return [
    {
      label: "Open Folder...",
      hint: "Ctrl O",
      run: () => deps.workspace.showOpenFolder(),
    },
    {
      label: "Close Folder",
      hint: active
        ? (active.displayPath ?? active.hostPath ?? active.path)
        : "No folder open",
      disabled: !active,
      run: () => {
        if (active) void deps.workspace.closeFolder(active);
      },
    },
    ...(inProject
      ? [
          {
            label: "New Chat",
            hint: "Ctrl N",
            run: () => deps.chatCommand("newSession"),
          },
          {
            label: "Chat History",
            hint: "Ctrl H",
            run: () =>
              deps.chatCommand("navigateTo", { path: "/history", toggle: true }),
          },
          ...deps.settingsPanel.getSettingsButtons()
            .filter((button) => button.dataset.configTab)
            .map((button) => ({
              label: button.textContent!.trim(),
              run: () => deps.settingsPanel.openSettings(button),
            })),
          { label: "Toggle Explorer", hint: "Ctrl B", run: deps.toggleExplorer },
        ]
      : []),
    ...(inProject
      ? [
          {
            label: "Search Workspace",
            hint: "Ctrl Shift F",
            run: deps.palette.openWorkspaceSearch,
          },
          {
            label: "Problems",
            hint: "Ctrl Shift M",
            run: () => deps.showPanel("problems"),
          },
          {
            label: "Back",
            hint: "Alt Left",
            run: () => deps.editorTabs.navigateHistory("back"),
          },
          {
            label: "Forward",
            hint: "Alt Right",
            run: () => deps.editorTabs.navigateHistory("forward"),
          },
          {
            label: "Toggle Word Wrap",
            run: () =>
              deps.persistEditorPreferences({
                wordWrap: deps.getEditorPreferences().wordWrap === "on" ? "off" : "on",
              }),
          },
          {
            label: "Toggle Minimap",
            run: () =>
              deps.persistEditorPreferences({ minimap: !deps.getEditorPreferences().minimap }),
          },
          {
            label: "Toggle Tab Size",
            hint: "2 / 4 spaces",
            run: () =>
              deps.persistEditorPreferences({
                tabSize: deps.getEditorPreferences().tabSize === 2 ? 4 : 2,
              }),
          },
          {
            label: "Increase Font Size",
            run: () =>
              deps.persistEditorPreferences({
                fontSize: Math.min(22, deps.getEditorPreferences().fontSize + 1),
              }),
          },
          {
            label: "Decrease Font Size",
            run: () =>
              deps.persistEditorPreferences({
                fontSize: Math.max(11, deps.getEditorPreferences().fontSize - 1),
              }),
          },
          {
            label: "Reset Editor Settings",
            run: () => deps.persistEditorPreferences(DEFAULT_EDITOR_PREFERENCES),
          },

          {
            label: "Split Editor Right",
            hint: "Ctrl \\",
            run: () => deps.editorTabs.splitEditorGroup("horizontal"),
          },
          {
            label: "Split Editor Down",
            run: () => deps.editorTabs.splitEditorGroup("vertical"),
          },
          {
            label: "Move Tab to Next Group",
            run: () => deps.editorTabs.moveActiveTabToNextGroup(),
          },
          {
            label: "Focus Next Group",
            run: () => deps.editorTabs.focusEditorGroupRelative(1),
          },
          {
            label: "Focus Previous Group",
            run: () => deps.editorTabs.focusEditorGroupRelative(-1),
          },
          {
            label: "Close Editor Group",
            run: () =>
              void deps.editorTabs.closeEditorGroupById(deps.editorTabs.getGroupsState().activeGroupId),
          },
          {
            label: "Quick Open",
            hint: "Ctrl P",
            run: deps.palette.openQuickOpen,
          },
          {
            label: "Find",
            hint: "Ctrl F",
            run: () => void deps.editorTabs.getEditor()?.getAction("actions.find")?.run(),
          },
          {
            label: "Replace",
            hint: "Ctrl H",
            run: () =>
              void deps.editorTabs.getEditor()
                ?.getAction("editor.action.startFindReplaceAction")
                ?.run(),
          },
          {
            label: "Go to Line",
            hint: "Ctrl G",
            run: () => void deps.editorTabs.getEditor()?.getAction("editor.action.gotoLine")?.run(),
          },
          {
            label: "Go to Symbol in File",
            hint: "Ctrl Shift O",
            run: () =>
              void deps.editorTabs.getEditor()?.getAction("editor.action.quickOutline")?.run(),
          },
          {
            label: "Go to Definition",
            hint: "F12",
            run: () =>
              void deps.editorTabs.getEditor()?.getAction("editor.action.revealDefinition")?.run(),
          },
          {
            label: "Peek Definition",
            hint: "Alt F12",
            run: () =>
              void deps.editorTabs.getEditor()?.getAction("editor.action.peekDefinition")?.run(),
          },
          {
            label: "Find References",
            hint: "Shift F12",
            run: () =>
              void deps.editorTabs.getEditor()?.getAction("editor.action.goToReferences")?.run(),
          },
          {
            label: "Rename Symbol",
            hint: "F2",
            run: () => void deps.editorTabs.getEditor()?.getAction("editor.action.rename")?.run(),
          },
          {
            label: "Code Actions",
            hint: "Ctrl .",
            run: () => void deps.editorTabs.getEditor()?.getAction("editor.action.quickFix")?.run(),
          },
          {
            label: "Format Document",
            hint: "Shift Alt F",
            run: () =>
              void deps.editorTabs.getEditor()?.getAction("editor.action.formatDocument")?.run(),
          },
        ]
      : []),
    {
      label: "Toggle Terminal",
      hint: inProject ? "Ctrl `" : "Open a folder first",
      run: () => deps.togglePanel("terminal"),
    },
    { label: "Model Servers", hint: "Ctrl ,", run: deps.settingsPanel.openSettings },
    { label: "Show Logs", run: deps.diagnostics.showLogs },
    { label: "Home", run: () => deps.desktop.activate(null) },
    ...recent
      .filter(
        (r) =>
          r.exists &&
          !state.projects.some(
            (p) => (p.displayPath ?? p.hostPath ?? p.path) === r.path,
          ),
      )
      .map((r) => ({
        label: `Open ${r.name}`,
        hint: r.path,
        run: () => deps.workspace.openFolderEntry(r.path),
      })),
  ];
}
}
