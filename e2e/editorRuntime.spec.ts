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
