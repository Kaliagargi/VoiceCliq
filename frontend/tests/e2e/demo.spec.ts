import { expect, test } from "@playwright/test";

test("public demo replays a real cached lesson and supports interactive exploration", async ({ page }) => {
  await page.route("https://www.youtube.com/iframe_api", route => route.abort());
  let analysisRequests = 0;
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/lessons" && request.method() === "POST") analysisRequests++;
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Try it now" }).click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByRole("heading", { name: "Try an accessible lesson" })).toBeVisible();
  await expect(page.getByText("Ready to explore")).toBeVisible({ timeout: 8000 });
  await expect(page.getByRole("link", { name: "Original YouTube source" })).toHaveAttribute("href", "https://www.youtube.com/watch?v=ASVHu_uSxqo");
  await page.getByRole("button", { name: "What is a dominant strategy?" }).click();
  await expect(page.getByText("Matching cached evidence")).toBeVisible();
  await expect(page.getByText(/A PLAYER HAS A DOMINANT STRATEGY IF ONE CHOICE ALWAYS RESULTS/).last()).toBeVisible();
  await page.getByRole("button", { name: "The decisions of both players", exact: true }).click();
  await expect(page.getByText(/Correct! Both players/)).toBeVisible();
  expect(analysisRequests).toBe(0);
});
