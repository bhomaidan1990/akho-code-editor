import type { HostApi } from "../../integration/hostApi.ts";
import { byId, element } from "../shared/dom.ts";
import {
  ansiSegments,
  matchProblemsInText,
  type ProblemDiagnostic,
} from "../diagnostics/problems.ts";

export function stripAnsi(text: string): string {
  return text
    .replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[()][0-9A-B]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

export interface TerminalDeps {
  desktop: HostApi;
  ingestProblem: (problem: ProblemDiagnostic) => void;
  isPanelOpen: (panel?: "terminal") => boolean;
  isFolderSwitching: () => boolean;
}

export function createTerminalPanel(deps: TerminalDeps) {
  interface TerminalSession {
    id: string;
    name: string;
    pane: HTMLPreElement;
    rawText: string;
    offset: number;
    exited: boolean;
    polling?: boolean;
  }
  const terminals: TerminalSession[] = [];
  let activeTerminal: TerminalSession | undefined;
  let terminalCounter = 0;
  let terminalSplit = false;


  function terminalSize(pane: HTMLElement): { cols: number; rows: number } {
    return {
      cols: Math.max(20, Math.floor(pane.clientWidth / 7.2) || 80),
      rows: Math.max(5, Math.floor(pane.clientHeight / 18) || 24),
    };
  }

  function renderTerminalTabs() {
    const tabs = byId("terminal-tabs");
    tabs.replaceChildren(
      ...terminals.map((session) => {
        const tab = document.createElement("button");
        tab.type = "button";
        tab.role = "tab";
        tab.textContent = session.name;
        tab.setAttribute("aria-selected", String(session === activeTerminal));
        tab.className =
          "terminal-tab" + (session === activeTerminal ? " active" : "");
        tab.onclick = () => {
          activeTerminal = session;
          renderTerminalTabs();
          layoutTerminals();
          session.pane.focus();
        };
        return tab;
      }),
    );
  }

  function layoutTerminals() {
    const host = byId("terminal-panes");
    const visible = terminalSplit
      ? terminals.slice(-2)
      : activeTerminal
        ? [activeTerminal]
        : [];
    host.replaceChildren(...visible.map((s) => s.pane));
    for (const session of visible) {
      const { cols, rows } = terminalSize(session.pane);
      void deps.desktop.terminalResize(session.id, cols, rows).catch(() => undefined);
    }
  }

  function renderTerminal(session: TerminalSession) {
    session.pane.replaceChildren(
      ...ansiSegments(session.rawText).map((segment) => {
        const span = element("span", segment.className, segment.text);
        if (segment.style) span.setAttribute("style", segment.style);
        return span;
      }),
    );
  }

  async function pollTerminal(session: TerminalSession) {
    if (session.polling) return;
    session.polling = true;
    try {
      const result = await deps.desktop.terminalOutput(session.id, session.offset);
      if (result.data) {
        session.offset = result.offset;
        const atEnd =
          session.pane.scrollTop + session.pane.clientHeight >=
          session.pane.scrollHeight - 40;
        const chunk = stripAnsi(result.data);
        session.rawText = (session.rawText + result.data).slice(-200000);
        renderTerminal(session);
        for (const problem of matchProblemsInText(chunk)) {
          deps.ingestProblem(problem);
        }
        if (atEnd) session.pane.scrollTop = session.pane.scrollHeight;
      }
      if (result.exited !== null && !session.exited) {
        session.exited = true;
        session.rawText += `\n\x1b[33m[process exited ${result.exited}]\x1b[0m\n`;
        renderTerminal(session);
      }
    } catch {
      // Session gone after kill or workspace switch.
    } finally {
      session.polling = false;
    }
  }

  async function newTerminal() {
    const pane = document.createElement("pre");
    pane.className = "terminal-pane";
    pane.tabIndex = 0;
    pane.setAttribute("aria-label", "Terminal");
    byId("terminal-panes").append(pane);
    const { cols, rows } = terminalSize(pane);
    const { id } = await deps.desktop.terminalCreate(cols, rows);
    terminalCounter += 1;
    const session: TerminalSession = {
      id,
      name: `bash ${terminalCounter}`,
      pane,
      rawText: "",
      offset: 0,
      exited: false,
    };
    terminals.push(session);
    activeTerminal = session;
    pane.addEventListener("keydown", (event) => {
      let data: string | undefined;
      if (event.ctrlKey && event.key.length === 1) {
        data = String.fromCharCode(event.key.toUpperCase().charCodeAt(0) - 64);
      } else if (event.key === "Enter") data = "\r";
      else if (event.key === "Backspace") data = "\x7f";
      else if (event.key === "Tab") data = "\t";
      else if (event.key === "ArrowUp") data = "\x1b[A";
      else if (event.key === "ArrowDown") data = "\x1b[B";
      else if (event.key === "ArrowRight") data = "\x1b[C";
      else if (event.key === "ArrowLeft") data = "\x1b[D";
      else if (event.key.length === 1 && !event.metaKey) data = event.key;
      if (data !== undefined) {
        event.preventDefault();
        void deps.desktop.terminalInput(session.id, data).catch(() => undefined);
        setTimeout(() => void pollTerminal(session), 60);
      }
    });
    pane.addEventListener("click", () => {
      activeTerminal = session;
      renderTerminalTabs();
    });
    renderTerminalTabs();
    layoutTerminals();
    pane.focus();
    return session;
  }

  function resetTerminals() {
    terminals.length = 0;
    activeTerminal = undefined;
    terminalSplit = false;
    renderTerminalTabs();
    layoutTerminals();
  }

  function focusTerminal() {
    if (!terminals.length) {
      void newTerminal().catch((error) => {
        byId("terminal-panes").textContent = String(error?.message ?? error);
      });
    } else {
      layoutTerminals();
      activeTerminal?.pane.focus();
    }
  }

  function wireShellPanel() {
    byId("terminal-new").onclick = () => void newTerminal();
    byId("terminal-split").onclick = async () => {
      terminalSplit = !terminalSplit;
      if (terminalSplit && terminals.length < 2) await newTerminal();
      layoutTerminals();
      activeTerminal?.pane.focus();
    };
    byId("terminal-kill").onclick = async () => {
      if (!activeTerminal) return;
      const session = activeTerminal;
      await deps.desktop.terminalKill(session.id);
      terminals.splice(terminals.indexOf(session), 1);
      activeTerminal = terminals[terminals.length - 1];
      renderTerminalTabs();
      layoutTerminals();
      activeTerminal?.pane.focus();
    };
    setInterval(() => {
      if (deps.isPanelOpen("terminal") && !deps.isFolderSwitching())
        for (const session of terminals) void pollTerminal(session);
    }, 150);
    wirePanelResize();
  }

  function wirePanelResize() {
    const panel = byId("bottom-panel");
    const saved = Number(localStorage.getItem("akho.panelHeight"));
    if (saved >= 120) panel.style.setProperty("--panel-height", `${saved}px`);
    let startY = 0;
    let startHeight = 0;
    let maximized = false;
    let restoreHeight = 0;
    const setPanelHeight = (height: number) => {
      const clamped = Math.min(window.innerHeight * 0.8, Math.max(120, height));
      panel.style.setProperty("--panel-height", `${clamped}px`);
      localStorage.setItem("akho.panelHeight", String(Math.round(clamped)));
      layoutTerminals();
    };
    const startResize = (event: PointerEvent) => {
      if (!deps.isPanelOpen()) return;
      event.preventDefault();
      const rect = panel.getBoundingClientRect();
      startY = event.clientY;
      startHeight = rect.height;
      const move = (e: PointerEvent) =>
        setPanelHeight(startHeight + (startY - e.clientY));
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    };
    const handle = byId("panel-resize-handle");
    handle.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      startResize(event);
    });
    handle.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const delta = event.key === "ArrowUp" ? 16 : -16;
      setPanelHeight(panel.getBoundingClientRect().height + delta);
    });
    panel.addEventListener("pointerdown", (event) => {
      const rect = panel.getBoundingClientRect();
      if (event.clientY - rect.top > 6) return;
      startResize(event);
    });
    panel.addEventListener("dblclick", (event) => {
      const rect = panel.getBoundingClientRect();
      if (event.clientY - rect.top > 6) return;
      if (maximized) {
        panel.style.setProperty("--panel-height", `${restoreHeight}px`);
        maximized = false;
      } else {
        restoreHeight = rect.height;
        panel.style.setProperty(
          "--panel-height",
          `${Math.floor(window.innerHeight * 0.8)}px`,
        );
        maximized = true;
      }
      layoutTerminals();
    });
  }
  return { newTerminal, resetTerminals, focusTerminal, wireShellPanel };
}
