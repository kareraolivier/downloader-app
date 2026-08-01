import { expect, test } from "@playwright/test";

test.describe("VideoVault shell", () => {
  test("boots on the home page with the brand and URL field", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveTitle(/VideoVault/);
    await expect(page.getByRole("link", { name: /VideoVault/i })).toBeVisible();
    await expect(page.getByPlaceholder(/paste a video link/i)).toBeVisible();
  });

  test("navigates between the primary sections", async ({ page }) => {
    await page.goto("/");

    for (const section of ["Downloads", "History", "Settings", "About"]) {
      await page.getByRole("link", { name: section, exact: true }).click();
      await expect(page.getByRole("heading", { name: section, exact: true })).toBeVisible();
    }
  });

  test("rejects an obviously invalid URL before touching the backend", async ({ page }) => {
    await page.goto("/");

    await page.getByPlaceholder(/paste a video link/i).fill("not-a-url");
    await page.getByRole("button", { name: /^Analyze$/ }).click();

    await expect(page.getByText(/valid http\(s\) link/i)).toBeVisible();
  });
});
