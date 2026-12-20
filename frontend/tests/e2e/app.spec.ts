import { expect, test } from "@playwright/test";

test.describe("DrishtiAI public routes", () => {
  test("renders landing page with required branding and CTAs", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /learn without limitations/i })).toBeVisible();
    await expect(page.getByText("Accessible Videos")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Audio Descriptions", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Interactive Learning", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Contextual Learning", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Personalized Experience", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /start learning free/i })).toBeVisible();
  });

  test("navigates to login and validates empty form submission", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page.getByText(/valid email/i)).toBeVisible();
  });

  test("renders register, forgot-password, and system status pages", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByRole("heading", { name: /create your account/i })).toBeVisible();

    await page.goto("/forgot-password");
    await expect(page.getByRole("heading", { name: /forgot your password/i })).toBeVisible();

    await page.goto("/health");
    await expect(page.getByRole("heading", { name: /system status/i })).toBeVisible();
  });
});
