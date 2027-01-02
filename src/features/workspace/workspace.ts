import type { HostApi, ProjectState } from "../../integration/hostApi.ts";
import { byId, element } from "../shared/dom.ts";
import { askGentle, noticeGentle, type GentleChoice } from "../shared/gentle.ts";
import { fileIcon, folderIcon } from "../shared/icons.ts";
import { saveTab, type Tab } from "../review/review.ts";

export function folderBreadcrumbCrumbs(
  path: string,
): { label: string; path: string }[] {
  const parts = path.split("/").filter(Boolean);
  const crumbs: { label: string; path: string }[] = [{ label: "/", path: "/" }];
  parts.forEach((part, i) =>
    crumbs.push({ label: part, path: "/" + parts.slice(0, i + 1).join("/") }),
  );
  return crumbs;
}

export function workspacePaneSizes(
  hostWidth: number,
  showExplorer: boolean,
  storedChat: number,
): number[] {
  let explorer = Math.round(Math.min(340, Math.max(240, hostWidth * 0.22)));
  let chat = Math.round(
    Number.isFinite(storedChat) && storedChat >= 280
      ? Math.min(storedChat, 640)
      : Math.min(580, Math.max(240, hostWidth * 0.34)),
  );
  const editorTarget = Math.min(320, hostWidth);
  const visible = () => (showExplorer ? explorer : 0) + chat;
  if (hostWidth - visible() < editorTarget) {
    chat = Math.max(240, chat - (editorTarget - (hostWidth - visible())));
  }
  if (showExplorer && hostWidth - visible() < editorTarget) {
    explorer = Math.max(
      200,
      explorer - (editorTarget - (hostWidth - visible())),
    );
  }
  return [explorer, Math.max(0, hostWidth - visible()), chat];
}

export function restoredChatWidth(
  hostWidth: number,
  explorerWidth: number,
  currentChat: number,
  userChat: number | undefined,
): number | undefined {
  if (!userChat || userChat <= currentChat) return undefined;
  if (hostWidth - explorerWidth - userChat < 320) return undefined;
  return userChat;
}

export interface WorkspaceDeps {
  desktop: HostApi;
  setOverlay: (overlay: HTMLElement) => void;
  closeOverlays: () => void;
  getActiveProjectId: () => string | null;
  getTabs: () => Tab[];
  getProjectTabs: (projectId: string) => Tab[] | undefined;
  isPlanRunning: () => boolean;
}

export function createWorkspace(deps: WorkspaceDeps) {
  let folderBrowserPath = "";
  let folderBrowserParent: string | null = null;
  let folderBrowserEntries: { name: string; path: string; isDir: boolean }[] = [];
  let folderBrowserSelected = "";
  let folderBrowserPreviousHeading: string | null = null;
  let folderSwitching = false;
  let folderBrowserView: "list" | "grid" =
    localStorage.getItem("akho.folderBrowserView") === "grid" ? "grid" : "list";

  function folderBrowserOpenTarget(): string {
    const typed = byId<HTMLInputElement>("folder-browser-input").value.trim();
    return typed || folderBrowserSelected || folderBrowserPath;
  }

  function updateFolderBrowserOpenButton() {
    const target = folderBrowserOpenTarget();
    const button = byId("folder-browser-open");
    button.textContent =
      target && target !== folderBrowserPath
        ? "Open selected folder"
        : "Open this folder";
    button.title = target ? `Open ${target}` : "Open this folder";
  }

  function renderFolderBreadcrumb(path: string) {
    const nav = byId("folder-browser-breadcrumb");
    const crumbs = folderBreadcrumbCrumbs(path);
    nav.replaceChildren(
      ...crumbs.flatMap((crumb, i) => {
        const button = element("button", "", crumb.label);
        button.type = "button";
        button.title = crumb.path;
        if (i === crumbs.length - 1) button.setAttribute("aria-current", "page");
        button.onclick = () => void showOpenFolder(crumb.path);
        return i ? [element("span", "crumb-sep", "/"), button] : [button];
      }),
    );
  }

  function renderFolderEntries() {
    const list = byId("folder-browser-list");
    const filter = byId<HTMLInputElement>("folder-browser-filter")
      .value.trim()
      .toLowerCase();
    list.classList.toggle("grid", folderBrowserView === "grid");
    byId("folder-browser-view-list").setAttribute(
      "aria-pressed",
      String(folderBrowserView === "list"),
    );
    byId("folder-browser-view-grid").setAttribute(
      "aria-pressed",
      String(folderBrowserView === "grid"),
    );
    const entries = folderBrowserEntries.filter(
      (entry) => !filter || entry.name.toLowerCase().includes(filter),
    );
    if (!entries.length) {
      list.replaceChildren(
        element(
          "li",
          "muted",
          filter ? "No entries match the filter." : "Empty folder.",
        ),
      );
      return;
    }
    list.replaceChildren(
      ...entries.map((entry) => {
        const item = element(
          "li",
          entry.isDir ? "folder-entry" : "file-entry muted",
        );
        item.title = entry.path;
        item.tabIndex = 0;
        item.setAttribute("role", "option");
        item.setAttribute(
          "aria-selected",
          String(folderBrowserSelected === entry.path),
        );
        item.classList.toggle("selected", folderBrowserSelected === entry.path);
        const icon = element("span", "folder-entry-icon");
        icon.innerHTML = entry.isDir
          ? folderIcon(entry.name, false)
          : fileIcon(entry.name);
        const meta = entry.isDir
          ? "Folder"
          : entry.name.includes(".")
            ? entry.name.split(".").pop()!.toUpperCase() + " file"
            : "File";
        item.append(
          icon,
          element(
            "span",
            "folder-entry-name",
            entry.isDir ? entry.name + "/" : entry.name,
          ),
          element("span", "folder-entry-meta", meta),
        );
        const select = () => {
          folderBrowserSelected = entry.isDir ? entry.path : "";
          byId<HTMLInputElement>("folder-browser-input").value =
            folderBrowserSelected || folderBrowserPath;
          updateFolderBrowserOpenButton();
          for (const child of list.children) {
            const el = child as HTMLElement;
            const selected = el.title === folderBrowserSelected;
            el.classList.toggle("selected", selected);
            el.setAttribute("aria-selected", String(selected));
          }
        };
        item.onclick = select;
        item.ondblclick = () => {
          if (entry.isDir) void showOpenFolder(entry.path);
        };
        item.onkeydown = (event) => {
          if (event.key === "Enter" && entry.isDir) {
            event.preventDefault();
            void openFolderEntry(entry.path);
          } else if (event.key === " ") {
            event.preventDefault();
            select();
          }
        };
        return item;
      }),
    );
  }

  function cancelOpenFolder() {
    // Browsing never activates a workspace, so the previous heading and
    // tree are still live. Restore the heading text defensively and close.
    if (folderBrowserPreviousHeading !== null) {
      byId("workspace-name").textContent = folderBrowserPreviousHeading;
    }
    folderBrowserSelected = "";
    deps.closeOverlays();
  }

  async function showOpenFolder(path?: string) {
    byId("file-menu").hidden = true;
    if (path === undefined) {
      const shown = document.getElementById("workspace-path")?.textContent?.trim();
      path = shown && shown.startsWith("/") ? shown : "";
    }
    if (byId("folder-browser").hidden) {
      folderBrowserPreviousHeading = byId("workspace-name").textContent;
    }
    deps.setOverlay(byId("folder-browser"));
    const note = byId("folder-browser-note");
    const list = byId("folder-browser-list");
    try {
      const listing = await deps.desktop.browseFolders(path);
      folderBrowserPath = listing.path;
      folderBrowserParent = listing.parent;
      folderBrowserEntries = listing.entries;
      folderBrowserSelected = "";
      byId("folder-browser-path").textContent = listing.path;
      byId<HTMLInputElement>("folder-browser-input").value = listing.path;
      byId<HTMLInputElement>("folder-browser-filter").value = "";
      const depth = listing.path.split("/").filter(Boolean).length;
      note.textContent =
        (depth <= 1 ? "System folder. " : "") +
        "The agent can write in the opened folder wherever your OS user can. Only open folders you trust. Single click selects, double-click or Go browses, Enter or Open opens the typed, selected, or current folder.";
      note.title = listing.warning ?? "";
      renderFolderBreadcrumb(listing.path);
      renderFolderEntries();
      updateFolderBrowserOpenButton();
    } catch (error) {
      note.textContent = String((error as Error)?.message ?? error);
      list.replaceChildren();
    }
  }

  async function confirmReplaceFolder(path: string): Promise<boolean> {
    const current = document
      .getElementById("workspace-path")
      ?.textContent?.trim();
    if (!deps.getActiveProjectId() || current === path) return true;
    const dirty = deps.getTabs().filter(
      (tab) => tab.model.getAlternativeVersionId() !== tab.savedVersion,
    );
    const running = deps.isPlanRunning() === true;
    if (!dirty.length && !running) return true;
    const choices: GentleChoice[] = [];
    if (dirty.length) {
      choices.push({ id: "save", label: "Save all and open", primary: true });
      choices.push({ id: "discard", label: "Discard unsaved and open" });
    } else {
      choices.push({ id: "stop", label: "Stop run and open", primary: true });
    }
    choices.push({ id: "cancel", label: "Cancel" });
    const details = [
      dirty.length
        ? `Unsaved files: ${dirty.map((tab) => tab.path).join(", ")}.`
        : "",
      running ? "A run is active and will stop." : "",
      "Opening the new folder replaces the current folder. Chat history is preserved.",
    ]
      .filter(Boolean)
      .join(" ");
    const choice = await askGentle("Replace current folder?", details, choices);
    if (choice === "save") {
      for (const tab of dirty) await saveTab(tab, deps.desktop, confirm);
      return dirty.every(
        (tab) => tab.model.getAlternativeVersionId() === tab.savedVersion,
      );
    }
    return choice === "discard" || choice === "stop";
  }

  async function openFolderEntry(path: string) {
    const depth = path.split("/").filter(Boolean).length;
    if (
      depth <= 1 &&
      !window.confirm(
        `Open ${path} as a workspace? The agent will be able to write wherever your OS user permissions allow, including system folders.`,
      )
    ) {
      return;
    }
    try {
      if (!(await confirmReplaceFolder(path))) return;
      folderSwitching = true;
      await new Promise((resolve) => setTimeout(resolve, 200));
      const entry = await deps.desktop.openFolderPath(path);
      const shown = entry.displayPath ?? entry.hostPath ?? entry.path;
      const deadline = Date.now() + 5000;
      while (
        document.getElementById("workspace-path")?.textContent?.trim() !==
          shown &&
        Date.now() < deadline
      ) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      if (
        document.getElementById("workspace-path")?.textContent?.trim() !== shown
      ) {
        throw new Error(`Folder opened but Explorer did not switch to ${shown}`);
      }
      deps.closeOverlays();
    } catch (error) {
      const message = String((error as Error)?.message ?? error);
      byId("folder-browser-note").textContent = message;
      noticeGentle(message);
    } finally {
      folderSwitching = false;
    }
  }

  async function renderRecent() {
    const recent = await deps.desktop.recent();
    const list = byId("recent");
    if (!recent.length) {
      list.replaceChildren(
        element("li", "muted empty", "Folders you open appear here."),
      );
      return;
    }
    list.replaceChildren(
      ...recent.map((entry) => {
        const item = element("li", entry.exists ? "" : "missing");
        const open = element("button", "recent-open");
        const icon = element("span", "icon");
        icon.innerHTML = folderIcon(entry.name, false);
        const text = element("span", "recent-text");
        text.append(
          element("span", "recent-name", entry.name),
          element("span", "recent-path", entry.path),
        );
        open.append(icon, text);
        open.disabled = !entry.exists;
        open.onclick = () => void openFolderEntry(entry.path);
        const forget = element("button", "icon-button small forget");
        forget.title = "Remove from list";
        forget.setAttribute("aria-label", `Remove ${entry.name} from list`);
        forget.innerHTML =
          '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" /></svg>';
        forget.onclick = async () => {
          await deps.desktop.forgetRecent(entry.path);
          await renderRecent();
        };
        item.append(open, forget);
        return item;
      }),
    );
  }

  async function closeFolder(project: { id: string; name: string }) {
    const dirty = (
      deps.getProjectTabs(project.id) ??
      (project.id === deps.getActiveProjectId() ? deps.getTabs() : [])
    ).some((t) => t.model.getAlternativeVersionId() !== t.savedVersion);
    const running =
      project.id === deps.getActiveProjectId() && deps.isPlanRunning() === true;
    if (running) {
      const choice = await askGentle(
        "Run in progress",
        `A run is active in ${project.name}. Keep it running in the background, or stop it and close the folder? Chat history is preserved either way.`,
        [
          { id: "background", label: "Keep running in background" },
          { id: "stop-close", label: "Stop and close", primary: true },
          { id: "cancel", label: "Cancel" },
        ],
      );
      if (choice !== "stop-close") {
        return;
      }
    } else if (dirty) {
      const choice = await askGentle(
        "Unsaved files",
        `${project.name} has unsaved files. Save them before closing? Chat history is preserved.`,
        [
          { id: "save", label: "Save all and close", primary: true },
          { id: "close", label: "Discard and close" },
          { id: "keep", label: "Keep open" },
        ],
      );
      if (choice === "save") {
        for (const tab of deps.getTabs().filter(
          (entry) =>
            entry.model.getAlternativeVersionId() !== entry.savedVersion,
        )) {
          await saveTab(tab, deps.desktop, confirm);
        }
        if (
          deps.getTabs().some(
            (entry) =>
              entry.model.getAlternativeVersionId() !== entry.savedVersion,
          )
        ) {
          return;
        }
      } else if (choice !== "close") {
        return;
      }
    }
    folderSwitching = true;
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      await deps.desktop.closeProject(project.id);
    } catch (error) {
      noticeGentle(
        error instanceof Error ? error.message : "Could not close folder.",
      );
    } finally {
      folderSwitching = false;
    }
  }

  function renderProjectTabs(state: ProjectState) {
    byId("home").classList.toggle("active", !state.activeId);
    const closeButton = byId<HTMLButtonElement>("file-menu-close");
    closeButton.disabled = !state.activeId;
    closeButton.setAttribute("aria-disabled", String(!state.activeId));
    const active = state.projects.find(
      (project) => project.id === state.activeId,
    );
    if (active) {
      byId("workspace-name").textContent = active.name;
      const shown = active.displayPath ?? active.hostPath ?? active.path;
      byId("workspace-name").title = shown;
      const pathEl = document.getElementById("workspace-path");
      if (pathEl) {
        pathEl.textContent = shown;
        pathEl.title = shown;
      }
    } else {
      byId("workspace-name").textContent = "";
      byId("workspace-name").title = "";
      const pathEl = document.getElementById("workspace-path");
      if (pathEl) {
        pathEl.textContent = "";
        pathEl.title = "";
      }
    }
  }

  function wireFolderBrowser() {
    byId("folder-browser-up").onclick = () => {
      if (folderBrowserParent !== null) void showOpenFolder(folderBrowserParent);
    };
    byId("folder-browser-open").onclick = () =>
      void openFolderEntry(folderBrowserOpenTarget());
    byId<HTMLInputElement>("folder-browser-input").oninput =
      updateFolderBrowserOpenButton;
    byId("folder-browser-cancel").onclick = cancelOpenFolder;
    byId<HTMLInputElement>("folder-browser-filter").oninput = renderFolderEntries;
    for (const view of ["list", "grid"] as const) {
      byId("folder-browser-view-" + view).onclick = () => {
        folderBrowserView = view;
        localStorage.setItem("akho.folderBrowserView", view);
        renderFolderEntries();
      };
    }
    byId("folder-browser-go").onclick = () =>
      void showOpenFolder(
        byId<HTMLInputElement>("folder-browser-input").value.trim(),
      );
    byId<HTMLInputElement>("folder-browser-input").onkeydown = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void openFolderEntry(folderBrowserOpenTarget());
      }
    };
  }

  return {
    showOpenFolder,
    openFolderEntry,
    renderRecent,
    closeFolder,
    renderProjectTabs,
    wireFolderBrowser,
    isFolderSwitching: () => folderSwitching,
  };
}
