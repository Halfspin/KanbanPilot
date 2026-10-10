import { expect, type Page } from "@playwright/test";
import { seedBoard } from "../src/test/seedBoard";

// Signs in and resets the `user` board to the seed board. Note: this overwrites
// the stored board, including when running against the container.
export const signInWithSeedBoard = async (page: Page) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("user");
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: /sign in/i }).click();
  // Wait for the board: the login page also shows the "Kanban Pilot" heading.
  await expect(page.getByRole("button", { name: /log out/i })).toBeVisible();
  const reset = await page.request.put("/api/board", { data: seedBoard });
  expect(reset.ok(), `${reset.status()} ${await reset.text()}`).toBe(true);
  await page.reload();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);
};
