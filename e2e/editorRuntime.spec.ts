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
