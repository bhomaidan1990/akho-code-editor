import type { HostContext } from "./context.ts";
import type { HostApi, WorkspaceSearchResult } from "./types.ts";

export function createFilesModule(
  ctx: HostContext,
): Pick<
  HostApi,
  | "list"
  | "searchWorkspace"
  | "watchDirs"
  | "onFilesChanged"
  | "read"
  | "readImage"
  | "readPdf"
  | "write"
  | "createFile"
  | "renameFile"
  | "deleteFile"
  | "complete"
  | "fileEdited"
  | "tabChanged"
  | "settleDiff"
  | "reviewDiff"
> {
  const session = ctx.session;
  return {
  async list(dir) {
    const body = await ctx.api(
      `/api/workspaces/${session.activeId}/files?path=${encodeURIComponent(dir)}`,
    );
    return body.entries ?? [];
  },
  async searchWorkspace(query, maxResults = 200) {
    const results: WorkspaceSearchResult[] = [];
    const queue = ["."];
    let read = 0;
    while (queue.length && results.length < maxResults && read < 500) {
      const dir = queue.shift()!;
      for (const entry of await ctx.host().list(dir)) {
        const path = dir === "." ? entry.name : `${dir}/${entry.name}`;
        if (entry.isDir) {
          queue.push(path);
          continue;
        }
        read++;
        const content = await ctx.host().read(path).catch(() => "");
        content.split("\n").forEach((text, index) => {
          if (text.includes(query) && results.length < maxResults) {
            results.push({ filepath: path, lineNumber: index + 1, text });
          }
        });
      }
    }
    return results;
  },
  watchDirs() {},
  onFilesChanged(handler) {
    ctx.handlers.filesChanged.push(handler);
  },
  async read(path) {
    const body = await ctx.api(
      `/api/workspaces/${session.activeId}/file?path=${encodeURIComponent(ctx.workspace.filePath(path))}`,
    );
    return body.content ?? "";
  },
  async readImage(path) {
    const body = await ctx.api(
      `/api/workspaces/${await ctx.workspace.workspaceId()}/binary?path=${encodeURIComponent(ctx.workspace.filePath(path))}`,
    );
    return {
      dataUrl: `data:${body.contentType};base64,${body.base64}`,
      size: body.size ?? 0,
    };
  },
  async readPdf(path) {
    const body = await ctx.api(
      `/api/workspaces/${await ctx.workspace.workspaceId()}/binary?path=${encodeURIComponent(ctx.workspace.filePath(path))}`,
    );
    const binary = atob(body.base64 ?? "");
    return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  },
  async write(path, content) {
    await ctx.api(
      `/api/workspaces/${session.activeId}/file?path=${encodeURIComponent(ctx.workspace.filePath(path))}`,
      { method: "PUT", body: JSON.stringify({ content }) },
    );
    ctx.handlers.filesChanged.forEach((h) => h("."));
  },
  async createFile(path, content) {
    await ctx.host().write(path, content);
  },
  async renameFile(oldPath, newPath) {
    await ctx.api(
      `/api/workspaces/${await ctx.workspace.workspaceId()}/file?path=${encodeURIComponent(ctx.workspace.filePath(oldPath))}`,
      {
        method: "PATCH",
        body: JSON.stringify({ newPath: ctx.workspace.filePath(newPath) }),
      },
    );
    ctx.handlers.filesChanged.forEach((h) => h("."));
  },
  async deleteFile(path) {
    await ctx.api(
      `/api/workspaces/${await ctx.workspace.workspaceId()}/file?path=${encodeURIComponent(ctx.workspace.filePath(path))}`,
      { method: "DELETE" },
    );
    ctx.handlers.filesChanged.forEach((h) => h("."));
  },
  async complete(_projectId, input) {
    try {
      const data = await ctx.socket.sendAndWait(
        "autocomplete/complete",
        input,
        10000,
      );
      return Array.isArray(data) ? data : (data?.completions ?? []);
    } catch {
      return [];
    }
  },
  fileEdited(_projectId, edit) {
    ctx.socket.send("files/smallEdit", edit);
  },
  tabChanged(_projectId, change, fileUri) {
    ctx.socket.send(change === "opened" ? "files/opened" : "files/closed", {
      filepath: fileUri,
    });
  },
  settleDiff(accept, settle) {
    ctx.socket.send("desktop/settleReview", { accept, ...settle });
  },
  reviewDiff(review) {
    ctx.socket.send("editTx/review", review);
  },
  };
}
