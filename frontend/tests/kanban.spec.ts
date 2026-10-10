import { expect, test, type Page } from "@playwright/test";
import { seedBoard } from "../src/test/seedBoard";

// Each test starts from the seed board. Note: this overwrites the stored board
// of `user`, including when running against the container.
test.beforeEach(async ({ page }) => {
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
});

// Reload once the in-flight save has finished.
const reloadAfterSave = async (page: Page) => {
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);
};

test("loads the kanban board", async ({ page }) => {
  await expect(page.getByTestId("card-card-1")).toContainText("Align roadmap themes");
});

test("adds a card and keeps it after reload", async ({ page }) => {
  const firstColumn = page.locator('[data-testid^="column-"]').first();
  await firstColumn.getByRole("button", { name: /add a card/i }).click();
  await firstColumn.getByPlaceholder("Card title").fill("Playwright card");
  await firstColumn.getByPlaceholder("Details").fill("Added via e2e.");
  await firstColumn.getByRole("button", { name: /add card/i }).click();
  await expect(firstColumn.getByText("Playwright card")).toBeVisible();

  await reloadAfterSave(page);
  await expect(firstColumn.getByText("Playwright card")).toBeVisible();
});

test("edits a card and keeps it after reload", async ({ page }) => {
  const card = page.getByTestId("card-card-1");
  await card.getByRole("button", { name: /edit align roadmap themes/i }).click();
  await card.getByLabel("Card title").fill("Edited in e2e");
  await card.getByLabel("Card details").fill("New details.");
  await card.getByRole("button", { name: /save/i }).click();
  await expect(card.getByText("Edited in e2e")).toBeVisible();

  await reloadAfterSave(page);
  await expect(card.getByText("Edited in e2e")).toBeVisible();
  await expect(card.getByText("New details.")).toBeVisible();
});

test("deletes a card and keeps it deleted after reload", async ({ page }) => {
  await page.getByRole("button", { name: "Delete Align roadmap themes", exact: true }).click();
  await expect(page.getByTestId("card-card-1")).toHaveCount(0);

  await reloadAfterSave(page);
  await expect(page.getByTestId("card-card-1")).toHaveCount(0);
});

test("renames a column and keeps it after reload", async ({ page }) => {
  const title = page.getByTestId("column-col-backlog").getByLabel("Column title");
  await title.fill("Ideas");
  await title.blur();

  await reloadAfterSave(page);
  await expect(title).toHaveValue("Ideas");
});

test("moves a card between columns and keeps it after reload", async ({ page }) => {
  const card = page.getByTestId("card-card-1");
  const targetColumn = page.getByTestId("column-col-review");
  const cardBox = await card.boundingBox();
  const columnBox = await targetColumn.boundingBox();
  if (!cardBox || !columnBox) {
    throw new Error("Unable to resolve drag coordinates.");
  }

  await page.mouse.move(
    cardBox.x + cardBox.width / 2,
    cardBox.y + cardBox.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(
    columnBox.x + columnBox.width / 2,
    columnBox.y + 120,
    { steps: 12 }
  );
  await page.mouse.up();
  await expect(targetColumn.getByTestId("card-card-1")).toBeVisible();

  await reloadAfterSave(page);
  await expect(targetColumn.getByTestId("card-card-1")).toBeVisible();
});
