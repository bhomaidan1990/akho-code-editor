import { Allotment, LayoutPriority, type AllotmentHandle } from "allotment";
import { createRef, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  isEditorSplit,
  type EditorGroupsState,
  type EditorLayoutNode,
} from "../editor/editorGroups.ts";
import { restoredChatWidth, workspacePaneSizes } from "./workspace.ts";

interface WorkspacePanes {
  explorer: HTMLElement;
  editor: HTMLElement;
  chat: HTMLElement;
}

export interface WorkspaceSplit {
  setExplorerVisible(visible: boolean): void;
  resizeChat(delta: number): void;
  ensureEditorVisible(): boolean;
}

function Adopt({ node }: { node: HTMLElement }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current!.append(node);
  }, [node]);
  return <div ref={host} className="split-pane" />;
}

export function mountWorkspaceSplit(
  host: HTMLElement,
  panes: WorkspacePanes,
  explorerVisible: boolean,
): WorkspaceSplit {
  const root = createRoot(host);
  const handle = createRef<AllotmentHandle>();
  let showExplorer = explorerVisible;
  let sizes: number[] | undefined;
  const storedChat = Number(localStorage.getItem("akho-chat-width"));
  let userChatWidth =
    Number.isFinite(storedChat) && storedChat >= 280
      ? Math.min(storedChat, 640)
      : undefined;
  const render = () => {
    if (!sizes) {
      if (host.clientWidth === 0) return;
      sizes = workspacePaneSizes(
        host.clientWidth,
        showExplorer,
        Number(localStorage.getItem("akho-chat-width")),
      );
    }
    const [explorer, , chat] = sizes;
    flushSync(() =>
      root.render(
        <Allotment
          ref={handle}
          defaultSizes={sizes}
          proportionalLayout={false}
          separator={false}
          onChange={(next) => {
            sizes = next;
            if (next[2] >= 280 && next[1] >= 320) {
              userChatWidth = Math.min(Math.round(next[2]), 640);
              localStorage.setItem("akho-chat-width", String(userChatWidth));
            }
          }}
        >
          <Allotment.Pane
            visible={showExplorer}
            minSize={200}
            preferredSize={explorer}
            priority={LayoutPriority.Low}
          >
            <Adopt node={panes.explorer} />
          </Allotment.Pane>
          <Allotment.Pane minSize={0} priority={LayoutPriority.High}>
            <Adopt node={panes.editor} />
          </Allotment.Pane>
          <Allotment.Pane
            minSize={240}
            preferredSize={chat}
            priority={LayoutPriority.Low}
          >
            <Adopt node={panes.chat} />
          </Allotment.Pane>
        </Allotment>,
      ),
    );
  };
  new ResizeObserver((_entries, observer) => {
    if (host.clientWidth === 0) return;
    observer.disconnect();
    render();
  }).observe(host);
  const paneWidth = (node: HTMLElement) => node.parentElement!.offsetWidth;
  const fitEditor = () => {
    if (!handle.current || host.clientWidth === 0) return false;
    const explorerNow = showExplorer ? paneWidth(panes.explorer) : 0;
    const restored = restoredChatWidth(
      host.clientWidth,
      explorerNow,
      paneWidth(panes.chat),
      userChatWidth,
    );
    if (restored !== undefined && paneWidth(panes.editor) >= 328) {
      handle.current.resize([
        explorerNow,
        host.clientWidth - explorerNow - restored,
        restored,
      ]);
      return true;
    }
    if (paneWidth(panes.editor) >= 328) return true;
    const explorer = showExplorer
      ? Math.min(
          paneWidth(panes.explorer),
          Math.max(200, host.clientWidth - 568),
        )
      : 0;
    const available = host.clientWidth - explorer;
    if (available <= 0) return false;
    const chat = Math.min(248, Math.max(0, available - 320));
    const editor = Math.min(560, Math.max(0, available - Math.max(chat, 248)));
    handle.current.resize([
      explorer,
      editor,
      Math.max(0, available - editor),
    ]);
    return true;
  };
  let fitQueued = false;
  const scheduleFit = () => {
    if (fitQueued) return;
    fitQueued = true;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        fitQueued = false;
        fitEditor();
      }),
    );
  };
  new ResizeObserver(scheduleFit).observe(host);
  new ResizeObserver(scheduleFit).observe(panes.editor);
  host.addEventListener("dblclick", (event) => {
    const target = event.target as HTMLElement;
    if (!target.closest('[class*="sash"]')) return;
    const explorer = showExplorer ? paneWidth(panes.explorer) : 0;
    const chat = paneWidth(panes.chat);
    const full = host.clientWidth - explorer;
    const nextChat = chat >= full - 8 ? Math.min(420, full) : full;
    handle.current?.resize([explorer, full - nextChat, nextChat]);
    localStorage.setItem("akho-chat-width", String(Math.min(Math.round(nextChat), 640)));
  });
  return {
    setExplorerVisible(visible) {
      showExplorer = visible;
      render();
    },
    resizeChat(delta) {
      handle.current?.resize([
        showExplorer ? paneWidth(panes.explorer) : 0,
        paneWidth(panes.editor) - delta,
        paneWidth(panes.chat) + delta,
      ]);
    },
    ensureEditorVisible() {
      return fitEditor();
    },
  };
}

export interface EditorGroupLayout {
  update(
    state: EditorGroupsState,
    panes: ReadonlyMap<string, HTMLElement>,
    projectKey: string,
    onResize: (splitId: string, sizes: number[]) => void,
  ): void;
  dispose(): void;
}

function EditorGroupNode({
  node,
  panes,
  onResize,
}: {
  node: EditorLayoutNode;
  panes: ReadonlyMap<string, HTMLElement>;
  onResize: (splitId: string, sizes: number[]) => void;
}) {
  if (!isEditorSplit(node)) {
    const pane = panes.get(node.id);
    return pane ? <Adopt node={pane} /> : null;
  }

  return (
    <Allotment
      key={node.id}
      vertical={node.orientation === "vertical"}
      defaultSizes={node.sizes.map((size) => size * 1000)}
      onChange={(sizes) => onResize(node.id, sizes)}
      proportionalLayout={false}
    >
      {node.children.map((child) => (
        <Allotment.Pane
          key={child.id}
          minSize={node.orientation === "vertical" ? 140 : 220}
        >
          <EditorGroupNode node={child} panes={panes} onResize={onResize} />
        </Allotment.Pane>
      ))}
    </Allotment>
  );
}

export function mountEditorGroupLayout(host: HTMLElement): EditorGroupLayout {
  const root = createRoot(host);
  return {
    update(state, panes, projectKey, onResize) {
      flushSync(() =>
        root.render(
          <EditorGroupNode
            key={projectKey}
            node={state.root}
            panes={panes}
            onResize={onResize}
          />,
        ),
      );
    },
    dispose() {
      root.unmount();
    },
  };
}
