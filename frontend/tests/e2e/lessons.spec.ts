import { expect, test } from "@playwright/test";

test("review a submitted YouTube lesson before publication", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("drishtiai-auth-session", JSON.stringify({
    version: 0, state: { accessToken: "fixture", user: { role: "educator", name: "Tester" } },
  })));
  let published = false;
  await page.route("**/lessons**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.startsWith("/dashboard/")) return route.continue();
    if (url.pathname === "/lessons" && req.method() === "GET") return route.fulfill({json: []});
    if (url.pathname === "/lessons") {
      expect(req.postData()).toContain("https://youtu.be/OU3XJsNX6HI");
      expect(req.headers().authorization).toBe("Bearer fixture");
      return route.fulfill({json: {id: "example"}});
    }
    if (url.pathname.endsWith("/approve")) {
      expect(req.postDataJSON()).toEqual({reviewed:["claim"],rejected:["claim"]});
      published = true;
      return route.fulfill({json:{approved:true}});
    }
    return route.fulfill({json:{
      lesson_id:"example", mode:"live", approved:published, notice:published ? "Review complete" : "",
      pending: published ? [] : [{key:"claim",candidate:{text:"Proposed observation"}}],
    }});
  });
  await page.goto("/dashboard/upload");
  await page.getByRole("link",{name:/Upload PDF/}).click();
  await page.getByPlaceholder("https://youtu.be/…").fill("https://youtu.be/OU3XJsNX6HI");
  await page.getByRole("button",{name:"Submit lesson"}).click();
  await expect(page.getByText("Proposed observation")).toBeVisible();
  const approve = page.getByRole("button",{name:/I reviewed/});
  await expect(approve).toBeDisabled();
  await page.getByLabel("Reject").check();
  await approve.click();
  await expect(page.getByText("Review complete")).toBeVisible();
});
