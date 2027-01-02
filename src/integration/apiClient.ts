export function configValue(key: string): string {
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get(key);
  if (fromUrl) {
    localStorage.setItem(`akho.${key}`, fromUrl);
    return fromUrl;
  }
  return localStorage.getItem(`akho.${key}`) ?? "";
}

export function unavailable(name: string, detail: string): never {
  throw new Error(
    `${name}: akho-backend has no endpoint for this yet (${detail}). ` +
      "Nothing was changed.",
  );
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  label: string,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted)
      throw new Error(
        `${label} timed out after ${Math.round(timeoutMs / 1000)}s. Check the backend and machine, then click Connect again.`,
      );
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function createApiClient(options: {
  backendUrl: string;
  getActiveId(): string | null;
  reloadWorkspaces(): Promise<unknown>;
}) {
  async function api(
    path: string,
    init: RequestInit = {},
    retried = false,
    timeoutMs = 0,
  ): Promise<any> {
    const request = {
      ...init,
      headers: {
        "content-type": "application/json",
        ...init.headers,
      },
    };
    const response = timeoutMs
      ? await fetchWithTimeout(
          `${options.backendUrl}${path}`,
          request,
          timeoutMs,
          path.includes("/ssh/") ? "SSH status" : "Backend request",
        )
      : await fetch(`${options.backendUrl}${path}`, request);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = body.error ?? `backend ${response.status}`;
      const stale = path.match(/^\/api\/workspaces\/([^/]+)\//);
      if (!retried && response.status === 404 && detail === "unknown workspace" && stale) {
        const previous = decodeURIComponent(stale[1]);
        await options.reloadWorkspaces().catch(() => undefined);
        if (options.getActiveId() && options.getActiveId() !== previous) {
          return api(
            path.replace(
              `/api/workspaces/${stale[1]}/`,
              `/api/workspaces/${encodeURIComponent(options.getActiveId()!)}/`,
            ),
            init,
            true,
          );
        }
      }
      throw new Error(
        body.capability
          ? `${body.capability} deferred (501): ${detail}`
          : detail,
      );
    }
    return body;
  }
  return api;
}
