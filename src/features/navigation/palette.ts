import type { HostApi, WorkspaceSearchResult } from "../../integration/hostApi.ts";
import { byId, element } from "../shared/dom.ts";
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
