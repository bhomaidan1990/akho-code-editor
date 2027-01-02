import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path === "/api/workspaces" ? { workspaces: [] } : {};
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
});

test("built editor welcome renders in Chromium without page errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto("/");
  await expect(page.locator("#welcome")).toBeVisible();
  await expect(page.getByRole("button", { name: /Open Folder/ })).toBeVisible();
  await expect(page.locator("#chat-frame")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("editor.extras.previewAutocompleteBinary binary preview stays hidden until a binary file opens", async ({
  page,
}) => {
  await page.goto("/");
  const binary = page.locator("#binary-preview");
  await expect(binary).toHaveCount(1);
  await expect(binary).toBeHidden();
  await expect(binary).toHaveAttribute("role", "status");
});

test("opening and switching binary preview tabs hides Monaco and shows each filename", async ({
  page,
}) => {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let body: unknown = {};
    if (path === "/api/workspaces") {
      body = {
        workspaces: [{ id: "ws1", path: "/workspace/demo", name: "demo" }],
      };
    } else if (path === "/api/workspaces/ws1/files") {
      body = {
        entries: [
          { name: "notes.txt", isDir: false },
          { name: "archive.zip", isDir: false },
          { name: "payload.bin", isDir: false },
        ],
      };
    } else if (path === "/api/workspaces/ws1/file") {
      body = { content: "hello text file\n" };
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto("/");

  const binary = page.locator("#binary-preview");
  const binaryName = page.locator("#binary-preview-name");
  const monaco = page.locator("#editor");
  const treeFile = (name: string) =>
    page.locator(`#tree .node[data-path="${name}"]`);
  const tab = (name: string) => page.locator(`#tabs .tab[data-path="${name}"]`);

  await expect(treeFile("archive.zip")).toBeVisible();
  await treeFile("archive.zip").click();
  await expect(binary).toBeVisible();
  await expect(binaryName).toHaveText("archive.zip");
  await expect(binary).toContainText(
    "Binary file. It cannot be shown as text.",
  );
  await expect(monaco).toBeHidden();
  await expect(page.locator("#image-preview")).toBeHidden();
  await expect(page.locator("#pdf-preview")).toBeHidden();
  await expect(page.locator("#plan-preview")).toBeHidden();
  await expect(tab("archive.zip")).toHaveAttribute("aria-selected", "true");

  await treeFile("notes.txt").click();
  await expect(binary).toBeHidden();
  await expect(monaco).toBeVisible();
  await expect(monaco).toContainText("hello text file");
  await expect(tab("notes.txt")).toHaveAttribute("aria-selected", "true");
  await expect(tab("archive.zip")).toHaveAttribute("aria-selected", "false");

  await treeFile("payload.bin").click();
  await expect(binary).toBeVisible();
  await expect(binaryName).toHaveText("payload.bin");
  await expect(monaco).toBeHidden();
  await expect(tab("payload.bin")).toHaveAttribute("aria-selected", "true");

  await tab("notes.txt").click();
  await expect(binary).toBeHidden();
  await expect(monaco).toBeVisible();
  await expect(monaco).toContainText("hello text file");

  await tab("archive.zip").click();
  await expect(binary).toBeVisible();
  await expect(binaryName).toHaveText("archive.zip");
  await expect(monaco).toBeHidden();
  await expect(tab("archive.zip")).toHaveAttribute("aria-selected", "true");
  await expect(tab("payload.bin")).toHaveAttribute("aria-selected", "false");

  await tab("payload.bin").click();
  await expect(binary).toBeVisible();
  await expect(binaryName).toHaveText("payload.bin");
  await expect(monaco).toBeHidden();
  expect(errors).toEqual([]);
});

test("Settings Models ai-pc Connect click posts ssh connect and shows Connecting", async ({
  page,
}) => {
  const connectPosts: any[] = [];
  let connected = false;
  await page.routeWebSocket("**/ws**", (ws) => {
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw));
      const reply = (data: unknown) =>
        ws.send(
          JSON.stringify({ messageType: msg.messageType, messageId: msg.messageId, data }),
        );
      if (msg.messageType === "config/listCustomProviderModels") {
        reply([
          {
            name: "LlamaRack / llama.cpp",
            model: "AUTODETECT",
            provider: "llamarack",
            apiBase: "http://llamarack:8000/v1",
            hasKey: false,
          },
        ]);
      } else if (msg.messageType === "config/testCustomProvider") {
        reply({ ok: true, models: ["local-model"] });
      } else if (
        msg.messageType === "config/addCustomProviderModel" ||
        msg.messageType === "config/updateCustomProviderModel"
      ) {
        reply({ added: true });
      } else {
        reply({});
      }
    });
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let body: unknown = {};
    if (path === "/api/workspaces") {
      body = { workspaces: [{ id: "ws1", path: "/workspace/demo", name: "demo" }] };
    } else if (path === "/api/workspaces/ws1/files") {
      body = { entries: [] };
    } else if (path === "/api/capabilities") {
      body = {
        localInference: {
          provider: "llamarack",
          apiBase: "http://llamarack:8000/v1",
          models: ["local-model"],
        },
      };
    } else if (path === "/api/ssh/status") {
      body = {
        hosts: [
          {
            host: "ai-pc",
            displayName: "ai-pc",
            connected,
            models: connected ? ["Qwen3-Coder-30B-A3B"] : [],
            provider: "llamarack",
            remotePort: 8888,
            source: "saved",
            ...(connected ? { inferenceUrl: "http://127.0.0.1:18888/v1" } : {}),
          },
        ],
      };
    } else if (path === "/api/ssh/connect") {
      connectPosts.push(route.request().postDataJSON());
      await new Promise((resolve) => setTimeout(resolve, 600));
      connected = true;
      body = {
        connected: true,
        provider: "llamarack",
        remotePort: 8888,
        inferenceUrl: "http://127.0.0.1:18888/v1",
        models: ["Qwen3-Coder-30B-A3B"],
      };
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.route("**/chat/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>chat</body></html>" }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("#settings-nav [data-config-tab=providers]").click();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.getElementById("chat-frame")?.parentElement?.id,
      ),
    )
    .toBe("settings-main");
  await page.locator("#settings-nav [data-section=models]").click();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.getElementById("chat-frame")?.parentElement?.id,
      ),
    )
    .toBe("chat-slot");
  const row = page.locator("#ssh-hosts .provider", { hasText: "ai-pc" });
  await expect(row).toContainText("SSH disconnected");
  await expect(row).toContainText("0 models");
  const toggle = row.getByRole("button", { name: "Connect ai-pc" });
  await expect(toggle).toBeVisible();
  await expect(toggle).toBeEnabled();
  const hit = await toggle.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const top = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return {
      inert: Boolean((el as HTMLElement).closest("[inert]")),
      topIsToggle: top === el,
      top: top ? `${top.tagName}#${top.id}.${top.className}` : "none",
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    };
  });
  expect(hit, JSON.stringify(hit)).toMatchObject({ inert: false, topIsToggle: true });
  await toggle.click();
  await expect(toggle).toHaveText("Connecting");
  await expect(row).toContainText("SSH connecting");
  await expect
    .poll(() => connectPosts.length, { timeout: 5000 })
    .toBeGreaterThan(0);
  expect(connectPosts[0]).toMatchObject({ host: "ai-pc", disconnect: false });
  await expect(row).toContainText("SSH connected", { timeout: 10000 });
  await expect(page.locator("#ssh-hosts")).toContainText("Qwen3-Coder-30B-A3B");
  await expect(page.locator("#ssh-hosts")).not.toContainText("fleet-a");
  expect(errors).toEqual([]);
});


async function mockWorkspace(page: any, files: Record<string, string>) {
  await page.route("**/chat/**", (route: any) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<html><body>chat</body></html>",
    }),
  );
  await page.route("**/api/**", async (route: any) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let body: unknown = {};
    if (path === "/api/workspaces") {
      body = {
        workspaces: [{ id: "ws1", path: "/workspace/demo", name: "demo" }],
      };
    } else if (path === "/api/workspaces/ws1/files") {
      body = {
        entries: Object.keys(files).map((name) => ({ name, isDir: false })),
      };
    } else if (path === "/api/workspaces/ws1/file") {
      body = { content: files[url.searchParams.get("path") ?? ""] ?? "" };
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
}

test("Monaco TS worker loads beside the bundle and Problems states no language server", async ({
  page,
}) => {
  const workers: { url: string; status: number }[] = [];
  page.on("response", (response) => {
    if (/\.worker\.js($|\?)/.test(response.url())) {
      workers.push({ url: response.url(), status: response.status() });
    }
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await mockWorkspace(page, {
    "main.ts": "const answer: number = 42;\n",
    "broken.ts": "const broken: number = ;\n",
  });
  await page.goto("/");
  await page.locator('#tree .node[data-path="main.ts"]').click();
  await expect(page.locator("#editor")).toContainText("answer");
  await page.locator('[data-panel="problems"]').click();
  await expect(page.locator("#panel-problems")).toBeVisible();
  await expect(page.locator("#problems-list")).toContainText(
    "No language server is connected.",
  );
  await page.locator('#tree .node[data-path="broken.ts"]').click();
  await expect(page.locator("#editor")).toContainText("broken");
  await expect
    .poll(() => workers.some((w) => w.url.includes("ts.worker.js")), {
      timeout: 15000,
    })
    .toBe(true);
  expect(workers.every((w) => w.status === 200)).toBe(true);
  await expect(page.locator("#problems-list")).toContainText("broken.ts", {
    timeout: 15000,
  });
  expect(errors).toEqual([]);
});

test("narrow viewport keeps a usable editor pane without horizontal overflow", async ({
  page,
}) => {
  await mockWorkspace(page, { "main.ts": "const answer: number = 42;\n" });
  await page.goto("/");
  await page.locator('#tree .node[data-path="main.ts"]').click();
  await expect(page.locator("#editor")).toContainText("answer");
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(page.locator("#editor")).toContainText("answer");
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document.getElementById("editor-pane")!.getBoundingClientRect()
              .width,
        ),
      { timeout: 5000 },
    )
    .toBeGreaterThanOrEqual(320);
  const layout = await page.evaluate(() => {
    const editor = document.getElementById("editor-pane")!;
    const chat = document.getElementById("chat-slot")!;
    return {
      editorWidth: editor.getBoundingClientRect().width,
      chatWidth: chat.getBoundingClientRect().width,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(layout.editorWidth).toBeGreaterThanOrEqual(320);
  expect(layout.chatWidth).toBeGreaterThanOrEqual(240);
  expect(layout.overflow).toBeLessThanOrEqual(0);
});

test("review diff renders bounded and inline at narrow width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 700 });
  const lines = Array.from({ length: 2000 }, (_, i) => `export const v${i} = ${i};`);
  const original = lines.join("\n") + "\n";
  const modified =
    lines.map((line, i) => (i === 1000 ? "export const v1000 = 9999;" : line)).join("\n") +
    "\n";
  await page.routeWebSocket("**/ws**", (ws) => {
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw));
      ws.send(
        JSON.stringify({
          messageType: msg.messageType,
          messageId: msg.messageId,
          data: {},
        }),
      );
    });
    setTimeout(() => {
      ws.send(
        JSON.stringify({
          messageType: "desktop/applyState",
          messageId: "apply-1",
          data: {
            streamId: "stream-1",
            txId: "tx-1",
            status: "done",
            filepath: "main.ts",
            originalFileContent: original,
            fileContent: modified,
          },
        }),
      );
      ws.send(
        JSON.stringify({
          messageType: "desktop/openFile",
          messageId: "open-1",
          data: { filepath: "main.ts", txId: "tx-1" },
        }),
      );
    }, 300);
  });
  await mockWorkspace(page, { "main.ts": original });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto("/");
  const started = Date.now();
  await expect(page.locator("#diff-editor")).toBeVisible({
    timeout: 15000,
  });
  await expect(page.locator("#diff-editor")).toBeVisible();
  await expect(page.locator("#review-file")).toContainText("main.ts");
  await expect(page.locator("#review-stats")).not.toHaveText("", {
    timeout: 10000,
  });
  expect(Date.now() - started).toBeLessThan(10000);
  const inline = await page.evaluate(() => {
    const diff = document.getElementById("diff-editor")!;
    const originalPane = diff.querySelector<HTMLElement>(
      ".original-in-monaco-diff-editor",
    );
    return {
      width: diff.getBoundingClientRect().width,
      originalDisplay: originalPane
        ? getComputedStyle(originalPane).display
        : "missing",
      originalWidth: originalPane?.getBoundingClientRect().width ?? -1,
    };
  });
  expect(inline.width).toBeLessThan(900);
  expect(
    inline.originalDisplay === "none" ||
      inline.originalWidth < inline.width / 4,
    JSON.stringify(inline),
  ).toBe(true);
  expect(errors).toEqual([]);
});
