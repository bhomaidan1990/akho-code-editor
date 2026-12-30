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
