import type { HostApi } from "./types.ts";

export function createChatBridgeModule(): Pick<
  HostApi,
  "layout" | "setChatVisible" | "sendToChat"
> {
  return {
  layout(_bounds: { x: number; y: number; width: number; height: number }) {
    const frame = document.getElementById(
      "chat-frame",
    ) as HTMLIFrameElement | null;
    const settings = document.getElementById("settings-main");
    if (!frame) return;
    if (settings?.dataset.tab) {
      if (frame.parentElement !== settings) {
        const tab = settings.dataset.tab;
        frame.addEventListener(
          "load",
          () => {
            for (const delay of [0, 300, 1000]) {
              setTimeout(() => {
                frame.contentWindow?.postMessage(
                  {
                    type: "akho/chat",
                    messageType: "navigateTo",
                    data: { path: `/config?tab=${tab}` },
                  },
                  location.origin,
                );
              }, delay);
            }
          },
          { once: true },
        );
        settings.append(frame);
      }
      Object.assign(frame.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        zIndex: "1",
        visibility: "",
      });
    } else {
      const slot = document.getElementById("chat-slot");
      if (slot && frame.parentElement !== slot) slot.append(frame);
      frame.removeAttribute("style");
    }
  },
  setChatVisible(visible) {
    const frame = document.getElementById(
      "chat-frame",
    ) as HTMLIFrameElement | null;
    if (frame) frame.style.visibility = visible ? "" : "hidden";
    frame?.contentWindow?.postMessage(
      { type: "akho/setChatVisible", visible },
      location.origin,
    );
  },
  sendToChat(messageType, data) {
    const frame = document.getElementById(
      "chat-frame",
    ) as HTMLIFrameElement | null;
    frame?.contentWindow?.postMessage(
      { type: "akho/chat", messageType, data },
      location.origin,
    );
  },
  };
}
