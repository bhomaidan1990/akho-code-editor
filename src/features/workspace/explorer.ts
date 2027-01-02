import type { HostApi, PlanPanelState } from "../../integration/hostApi.ts";
import { byId, element } from "../shared/dom.ts";
import { askGentle, askGentleInput, noticeGentle, type GentleChoice } from "../shared/gentle.ts";
import { fileIcon, folderIcon } from "../shared/icons.ts";
import {
  explorerAncestorDirectories,
  explorerChildPath,
  explorerDirectoryForEntry,
  explorerParentDirectory,
  isSingleFileName,
} from "./explorerFileOperations.ts";
import {
  isManagedPlanPath,
  managedPlanDeleteWarning,
  managedPlanRelativePath,
  planMarkdownStatus,
} from "../planning/planPreview.ts";
import {
  groupsContainingTab,
  type EditorGroupsState,
} from "../editor/editorGroups.ts";
import type { Tab } from "../review/review.ts";

export function matchPlanPath(
  activePath: string | undefined,
  path: string,
): boolean {
  const active = activePath?.replaceAll("\\", "/");
  if (!active) return false;
  const normalized = path.replaceAll("\\", "/");
  if (active === normalized) return true;
  const shorter = active.length < normalized.length ? active : normalized;
  if (!shorter.includes("/")) return false;
  return (
    active.endsWith(`/${normalized}`) ||
    normalized.endsWith(`/${active}`)
  );
}

export interface ExplorerDeps {
  desktop: HostApi;
  getTree: () => HTMLElement;
  getTabs: () => Tab[];
  getGroupsState: () => EditorGroupsState;
  closeTab: (tab: Tab, groupId: string) => Promise<void>;
  openFile: (path: string) => Promise<unknown>;
  refreshGit: () => Promise<void>;
  getActiveProjectId: () => string | null;
  runShortcut: (command: string) => void;
  getPlanPanelState: () => PlanPanelState | undefined;
  syncPlanPanel: (state: PlanPanelState | undefined) => void;
  refreshManagedPlans: (force?: boolean) => Promise<void>;
  removeManagedPlanPath: (path: string) => void;
  renderTabs: () => void;
}

export function createExplorer(deps: ExplorerDeps) {
  const chevronIcon =
    '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M6 4l4 4-4 4" /></svg>';

  const openDirs = new Set<string>();
  let selectedExplorerDirectory = ".";

  function watchOpenDirs() {
    deps.desktop.watchDirs([
      ".",
      ...[...openDirs].filter((dir) =>
        dir
          .split("/")
          .slice(0, -1)
          .every((_, index, parts) =>
            openDirs.has(parts.slice(0, index + 1).join("/")),
          ),
      ),
    ]);
  }

  function openTabForPath(path: string) {
    return deps.getTabs().find((tab) => tab.path === path);
  }

  async function closeTabEverywhere(tab: Tab) {
    for (const groupId of groupsContainingTab(deps.getGroupsState(), tab.path)) {
      await deps.closeTab(tab, groupId);
    }
  }

  async function renameExplorerFile(path: string) {
    const name = await askGentleInput(
      "Rename file",
      path.split("/").pop() ?? path,
    );
    if (name === null) return;
    const nextName = name.trim();
    if (!isSingleFileName(nextName)) {
      noticeGentle("Enter a valid file name without path separators.");
      return;
    }
    const nextPath = explorerChildPath(explorerParentDirectory(path), nextName);
    if (nextPath === path) return;

    const tab = openTabForPath(path);
    if (tab && tab.model.getAlternativeVersionId() !== tab.savedVersion) {
      noticeGentle("Save or close the modified tab before renaming this file.");
      return;
    }

    try {
      await deps.desktop.renameFile(path, nextPath);
      if (tab) await closeTabEverywhere(tab);
      await deps.openFile(nextPath);
      await renderDir(".", deps.getTree(), 0);
      void deps.refreshGit();
      watchOpenDirs();
    } catch (error) {
      noticeGentle(
        error instanceof Error ? error.message : "Could not rename file.",
      );
    }
  }

  function isActivePlanPath(path: string): boolean {
    return matchPlanPath(deps.getPlanPanelState()?.markdownPath, path);
  }

  async function deleteManagedPlan(path: string) {
    const relative = managedPlanRelativePath(path);
    if (!relative) {
      noticeGentle("Only managed plan files can be deleted this way.");
      return;
    }
    if (isActivePlanPath(relative) && deps.getPlanPanelState()?.sessionId) {
      deps.desktop.sendToChat("desktop/planAction", {
        sessionId: deps.getPlanPanelState()!.sessionId,
        action: "delete",
      });
      return;
    }
    const wasActive = isActivePlanPath(relative);
    const tab = openTabForPath(relative);
    const warning = managedPlanDeleteWarning(relative, {
      active: wasActive,
      running: wasActive && deps.getPlanPanelState()?.running === true,
      status: tab ? planMarkdownStatus(tab.model.getValue()) : undefined,
    });
    if (!warning) {
      noticeGentle("Only managed plan files can be deleted this way.");
      return;
    }
    const choice = await askGentle("Delete managed plan?", warning, [
      { id: "cancel", label: "Cancel" },
      { id: "delete", label: "Delete managed plan", primary: true },
    ]);
    if (choice !== "delete") return;
    try {
      await deps.desktop.deleteFile(relative);
      if (tab) await closeTabEverywhere(tab);
      deps.removeManagedPlanPath(relative);
      deps.syncPlanPanel(wasActive ? undefined : deps.getPlanPanelState());
      await deps.refreshManagedPlans(true);
      await renderDir(".", deps.getTree(), 0);
      watchOpenDirs();
      void deps.refreshGit();
    } catch (error) {
      noticeGentle(
        error instanceof Error ? error.message : "Could not delete managed plan.",
      );
    }
  }

  async function deleteExplorerFile(path: string) {
    const tab = openTabForPath(path);
    if (tab && tab.model.getAlternativeVersionId() !== tab.savedVersion) {
      noticeGentle("Save or close the modified tab before deleting this file.");
      return;
    }
    const choice = await askGentle(
      "Delete file?",
      `Delete ${path}? This cannot be undone.`,
      [
        { id: "cancel", label: "Cancel" },
        { id: "delete", label: "Delete", primary: true },
      ],
    );
    if (choice !== "delete") return;

    try {
      await deps.desktop.deleteFile(path);
      if (tab) await closeTabEverywhere(tab);
      await renderDir(".", deps.getTree(), 0);
      watchOpenDirs();
    } catch (error) {
      noticeGentle(
        error instanceof Error ? error.message : "Could not delete file.",
      );
    }
  }

  async function createExplorerFile(directory: string) {
    const name = await askGentleInput("New file name", "");
    if (name === null) return;
    const filename = name.trim();
    if (!isSingleFileName(filename)) {
      noticeGentle("Enter a valid file name without path separators.");
      return;
    }

    const target = explorerChildPath(directory, filename);
    try {
      for (const ancestor of explorerAncestorDirectories(directory)) {
        openDirs.add(ancestor);
      }
      await deps.desktop.createFile(target, "");
      watchOpenDirs();
      await renderDir(".", deps.getTree(), 0);
      await deps.openFile(target);
    } catch (error) {
      noticeGentle(
        error instanceof Error ? error.message : "Could not create file.",
      );
    }
  }

  function openExplorerContextActions(path: string, isDirectory: boolean) {
    selectedExplorerDirectory = explorerDirectoryForEntry(path, isDirectory);
    const managedPlan = !isDirectory && isManagedPlanPath(path);
    const choices: GentleChoice[] = isDirectory
      ? [
          { id: "create", label: "New File" },
          { id: "close-folder", label: "Close Folder", disabled: !deps.getActiveProjectId() },
          { id: "cancel", label: "Cancel" },
        ]
      : managedPlan
        ? [
            { id: "delete", label: "Delete managed plan", primary: true },
            { id: "close-folder", label: "Close Folder", disabled: !deps.getActiveProjectId() },
            { id: "cancel", label: "Cancel" },
          ]
        : [
            { id: "create", label: "New File in Folder" },
            { id: "rename", label: "Rename" },
            { id: "delete", label: "Delete", primary: true },
            { id: "close-folder", label: "Close Folder", disabled: !deps.getActiveProjectId() },
            { id: "cancel", label: "Cancel" },
          ];
    void askGentle(
      isDirectory ? "Folder actions" : "File actions",
      path,
      choices,
    ).then((action) => {
      if (action === "create") {
        void createExplorerFile(selectedExplorerDirectory);
      } else if (action === "rename" && !isDirectory) {
        void renameExplorerFile(path);
      } else if (action === "delete" && !isDirectory) {
        if (isManagedPlanPath(path)) void deleteManagedPlan(path);
        else void deleteExplorerFile(path);
      } else if (action === "close-folder" && deps.getActiveProjectId()) {
        deps.runShortcut("close-folder");
      }
    });
  }

  function wireExplorerOperations() {
    byId<HTMLButtonElement>("explorer-new-file").onclick = () =>
      void createExplorerFile(selectedExplorerDirectory);
  }

  async function renderDir(dir: string, container: HTMLElement, depth: number) {
    const projectId = deps.getActiveProjectId();
    const entries = await deps.desktop.list(dir);
    if (projectId !== deps.getActiveProjectId()) return;
    const focusedPath =
      document.activeElement instanceof HTMLElement &&
      container.contains(document.activeElement)
        ? document.activeElement.dataset.path
        : undefined;
    container.dataset.dir = dir;
    container.dataset.depth = String(depth);
    container.replaceChildren(
      ...entries.map((entry) => {
        const path = dir && dir !== "." ? `${dir}/${entry.name}` : entry.name;
        const wrapper = document.createElement("div");
        const node = document.createElement("div");
        node.className = "node";
        node.style.paddingLeft = `${14 + depth * 14}px`;
        node.dataset.path = path;
        node.setAttribute("role", "treeitem");
        node.tabIndex = 0;
        if (entry.isDir) {
          node.setAttribute("aria-expanded", "false");
        }
        const twisty = document.createElement("span");
        twisty.className = "twisty";
        twisty.innerHTML = entry.isDir ? chevronIcon : "";
        const label = document.createElement("span");
        label.className = "label";
        label.textContent = entry.name;
        const icon = element("span", "icon");
        icon.innerHTML = entry.isDir
          ? folderIcon(entry.name, false)
          : fileIcon(entry.name);
        node.append(twisty, icon, label);
        node.title = entry.name;
        node.onfocus = () => {
          selectedExplorerDirectory = explorerDirectoryForEntry(
            path,
            entry.isDir,
          );
        };
        node.oncontextmenu = (event) => {
          event.preventDefault();
          openExplorerContextActions(path, entry.isDir);
        };
        wrapper.append(node);
        if (entry.isDir) {
          const children = document.createElement("div");
          children.hidden = true;
          wrapper.append(children);
          const show = async (opening: boolean) => {
            icon.innerHTML = folderIcon(entry.name, opening);
            node.classList.toggle("open", opening);
            node.setAttribute("aria-expanded", String(opening));
            children.hidden = !opening;
            if (opening) {
              await renderDir(path, children, depth + 1);
            }
          };
          if (openDirs.has(path)) void show(true);
          node.onclick = async () => {
            const opening = Boolean(children.hidden);
            if (opening) openDirs.add(path);
            else openDirs.delete(path);
            watchOpenDirs();
            await show(opening);
          };
        } else {
          node.onclick = () => void deps.openFile(path);
        }
        node.onkeydown = (event) => {
          if (
            event.key === "ContextMenu" ||
            (event.shiftKey && event.key === "F10")
          ) {
            event.preventDefault();
            openExplorerContextActions(path, entry.isDir);
            return;
          }
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            node.click();
          }
          const expanded = node.getAttribute("aria-expanded");
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const nodes = [...deps.getTree().querySelectorAll<HTMLElement>(".node")].filter(
              (item) => item.checkVisibility(),
            );
            const step = event.key === "ArrowDown" ? 1 : -1;
            nodes[nodes.indexOf(node) + step]?.focus();
          } else if (event.key === "ArrowRight" && expanded === "false") {
            event.preventDefault();
            node.click();
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            if (expanded === "true") node.click();
            else
              (container.previousElementSibling as HTMLElement | null)?.focus();
          }
        };
        return wrapper;
      }),
    );
    if (focusedPath !== undefined) {
      container
        .querySelector<HTMLElement>(
          `.node[data-path="${CSS.escape(focusedPath)}"]`,
        )
        ?.focus();
    }
    // Re-apply the open-file highlight: refresh/project switch rebuild nodes.
    deps.renderTabs();
  }
  return {
    renderDir,
    watchOpenDirs,
    wireExplorerOperations,
    deleteManagedPlan,
    isActivePlanPath,
    openTabForPath,
    closeTabEverywhere,
    clearOpenDirs: () => openDirs.clear(),
  };
}
