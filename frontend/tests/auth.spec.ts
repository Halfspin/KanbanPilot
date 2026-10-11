import { expect, test } from "@playwright/test";

const signIn = async (page: import("@playwright/test").Page, password: string) => {
  await page.getByLabel("Username").fill("user");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
};

test("shows the login form when signed out", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(0);
});

test("rejects a wrong password", async ({ page }) => {
  await page.goto("/");
  await signIn(page, "wrong");
  await expect(page.getByText("Invalid username or password")).toBeVisible();
});

test("signs in, survives reload, and logs out", async ({ page }) => {
  await page.goto("/");
  await signIn(page, "password");
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);

  await page.reload();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);

  await page.getByRole("button", { name: /log out/i }).click();
  await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
});

for (const endpoint of ["me", "login"] as const) {
  for (const failure of ["server", "network"] as const) {
    test(`${endpoint} ${failure} failure shows an accurate auth error`, async ({ page }) => {
      const unhandled: string[] = [];
      page.on("pageerror", (error) => unhandled.push(error.message));
      await page.route(`**/api/${endpoint}`, async (route) => {
        if (failure === "network") await route.abort("failed");
        else await route.fulfill({ status: 500, json: {} });
      });
      await page.goto("/");
      if (endpoint === "me") {
        await expect(page.getByText(/Could not check your session. Reload/)).toBeVisible();
        await expect(page.getByLabel("Username")).toHaveCount(0);
        await page.unroute("**/api/me");
        await page.reload();
        await expect(page.getByLabel("Username")).toBeVisible();
      } else {
        await signIn(page, "password");
        await expect(page.getByText(/Could not reach the server. Please try signing in again/)).toBeVisible();
        await expect(page.getByLabel("Username")).toHaveValue("user");
        await expect(page.getByLabel("Password")).toHaveValue("password");
        await page.unroute("**/api/login");
        await page.getByRole("button", { name: "Sign in", exact: true }).click();
        await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
      }
      expect(unhandled).toEqual([]);
    });
  }
}
