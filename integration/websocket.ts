import type { HostHandlers, SocketChannel } from "./context.ts";

export function createSocketChannel(options: {
  backendUrl: string;
  getActiveId(): string | null;
  handlers: HostHandlers;
  ensureWorkspace(): Promise<unknown>;
}): SocketChannel {
  let socket: WebSocket | undefined;
  let socketWorkspace = "";
  const pending = new Map<
    string,
    { resolve: (data: any) => void; reject: (error: Error) => void }
  >();

  async function request(
    messageType: string,
    data: unknown,
    timeoutMs = 15000,
  ): Promise<any> {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      await options.ensureWorkspace().catch(() => undefined);
    }
    const deadline = Date.now() + 5000;
    while (
      (!socket || socket.readyState !== WebSocket.OPEN) &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      throw new Error("akho-backend WebSocket is not connected");
    }
    return new Promise((resolve, reject) => {
      const messageId = crypto.randomUUID();
      const timer = setTimeout(() => {
        pending.delete(messageId);
        reject(new Error(`akho-backend did not answer ${messageType}`));
      }, timeoutMs);
      pending.set(messageId, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      if (!send(messageType, data, messageId)) {
        clearTimeout(timer);
        pending.delete(messageId);
        reject(new Error("akho-backend WebSocket is not connected"));
      }
    });
  }
  function send(
    messageType: string,
    data: unknown,
    messageId?: string,
  ) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(
      JSON.stringify({
        messageType,
        messageId: messageId ?? crypto.randomUUID(),
        data,
        schemaVersion: 1,
        workspaceId: options.getActiveId() ?? undefined,
      }),
    );
    return true;
  }
  function connect() {
    const currentId = options.getActiveId();
    if (!currentId || socketWorkspace === currentId) return;
    const previous = socket;
    if (previous?.readyState === WebSocket.OPEN) previous.close();
    else if (previous && previous.readyState === WebSocket.CONNECTING) {
      previous.onopen = () => previous.close();
    }
    socketWorkspace = currentId;
    const base = options.backendUrl
      ? options.backendUrl.replace(/^http/, "ws")
      : `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
    const current = new WebSocket(
      `${base}/ws?workspace=${encodeURIComponent(currentId)}`,
    );
    socket = current;
    current.onmessage = (event) => {
      let msg: any;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const waiter = pending.get(msg.messageId);
      if (waiter) {
        pending.delete(msg.messageId);
        const data = msg.data;
        if (data && typeof data === "object" && "status" in data) {
          if (data.status === "error") {
            waiter.reject(new Error(data.error ?? "backend error"));
          } else {
            waiter.resolve(data.content ?? data);
          }
        } else {
          waiter.resolve(data);
        }
        return;
      }
      switch (String(msg.messageType).replace(/^host\//, "desktop/")) {
        case "desktop/planState":
          options.handlers.planState.forEach((h) => h(msg.data));
          break;
        case "desktop/modelState":
          options.handlers.modelState.forEach((h) => h(msg.data));
          break;
        case "desktop/applyState":
        case "applyState":
          options.handlers.applyState.forEach((h) => h(msg.data));
          break;
        case "desktop/openFile":
        case "openFile":
          options.handlers.openFile.forEach((h) => h(msg.data));
          break;
        case "desktop/insertText":
        case "insertText":
          options.handlers.insertText.forEach((h) => h(msg.data));
          break;
        case "desktop/command":
          options.handlers.command.forEach((h) => h(msg.data));
          break;
        case "files/changed":
          options.handlers.filesChanged.forEach((h) => h(msg.data?.dir ?? "."));
          break;
        case "desktop/context": {
          const result = options.handlers.context[0]?.(options.getActiveId() ?? "", msg.data);
          send("desktop/context", result ?? {}, msg.messageId);
          break;
        }
      }
    };
    current.onclose = () => {
      if (socket !== current) return;
      socketWorkspace = "";
      for (const waiter of pending.values()) {
        waiter.reject(new Error("akho-backend WebSocket closed"));
      }
      pending.clear();
    };
  }
  function close() {
    socket?.close();
    socket = undefined;
    socketWorkspace = "";
  }

  function sendAndWait(
    messageType: string,
    data: unknown,
    timeoutMs: number,
  ): Promise<any> {
    return new Promise((resolve, reject) => {
      const messageId = crypto.randomUUID();
      const timer = setTimeout(() => {
        pending.delete(messageId);
        reject(new Error(`akho-backend did not answer ${messageType}`));
      }, timeoutMs);
      pending.set(messageId, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      if (!send(messageType, data, messageId)) {
        clearTimeout(timer);
        pending.delete(messageId);
        reject(new Error("akho-backend WebSocket is not connected"));
      }
    });
  }

  return { connect, close, send, request, sendAndWait };
}
