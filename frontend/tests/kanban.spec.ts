import { expect, test, type Page } from "@playwright/test";
import { signInWithSeedBoard } from "./helpers";
import type { BoardData } from "../src/lib/kanban";
import { deferred } from "../src/test/deferred";

// Reach the activator through the same tab order a keyboard user follows.
const tabTo = async (page: Page, card: ReturnType<Page["getByTestId"]>) => {
  for (let index = 0; index < 80; index++) {
    if (await card.evaluate((node) => node === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(card).toBeFocused();
  return card;
};
const tabToCard = (page: Page, id = "card-1") => tabTo(page, page.getByTestId(`card-${id}`));

const keyboardOver = (page: Page, id: string) => expect(page.locator('[id^="DndLiveRegion"]')).toContainText(`was moved over droppable area ${id}.`);

const keyboardStart = async (page: Page, card: ReturnType<Page["getByTestId"]>, key = "Space") => {
  // Chromium can render the initial target before the sensor's deferred document
  // listener attaches. Observe that registration instead of delaying input.
  const session = await page.context().newCDPSession(page);
  try {
    const { result } = await session.send("Runtime.evaluate", { expression: "document" });
    const listenerCount = async () => {
      const { listeners } = await session.send("DOMDebugger.getEventListeners", { objectId: result.objectId!, depth: 0 });
      return listeners.filter((entry) => entry.type === "keydown").length;
    };
    const before = await listenerCount();
    await page.keyboard.press(key);
    await expect(card).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("drag-overlay")).toBeVisible();
    await keyboardOver(page, (await card.getAttribute("data-testid"))!.slice(5));
    await expect.poll(listenerCount).toBe(before + 1);
  } finally { await session.detach(); }
};

const collectSaves = (page: Page) => {
  const boards: BoardData[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/api/board")) boards.push(request.postDataJSON());
  });
  return boards;
};

const keyboardDrop = async (page: Page, key = "Space") => {
  const response = page.waitForResponse((result) => result.request().method() === "PUT" && result.url().endsWith("/api/board"));
  await page.keyboard.press(key);
  expect((await response).ok()).toBe(true);
};

const columnCards = (page: Page, id: string) => page.getByTestId(`column-${id}`).locator('[data-testid^="card-"]');
const cardIds = (page: Page, id: string) => columnCards(page, id).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")!.slice(5)));

test.beforeEach(async ({ page }) => {
  await signInWithSeedBoard(page);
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
  await card.scrollIntoViewIfNeeded();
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

test("keyboard reorders down and up with one save per drop and survives reload", async ({ page }) => {
  const saves = collectSaves(page);
  const card = await tabToCard(page);
  await keyboardStart(page, card);
  await page.keyboard.press("ArrowDown");
  await keyboardOver(page, "card-2");
  await keyboardDrop(page);
  await expect.poll(() => cardIds(page, "col-backlog")).toEqual(["card-2", "card-1"]);
  expect(saves).toHaveLength(1);
  expect(saves[0].columns[0].cardIds).toEqual(["card-2", "card-1"]);
  await page.reload();
  await expect.poll(() => cardIds(page, "col-backlog")).toEqual(["card-2", "card-1"]);
  await tabToCard(page);
  await keyboardStart(page, card, "Enter");
  await page.keyboard.press("ArrowUp");
  await keyboardOver(page, "card-2");
  await keyboardDrop(page, "Enter");
  await expect.poll(() => cardIds(page, "col-backlog")).toEqual(["card-1", "card-2"]);
  expect(saves).toHaveLength(2);
  expect(saves[1].columns[0].cardIds).toEqual(["card-1", "card-2"]);
  await page.reload();
  await expect.poll(() => cardIds(page, "col-backlog")).toEqual(["card-1", "card-2"]);
});

test("keyboard moves into a populated column and restores focus after remount", async ({ page }) => {
  const saves = collectSaves(page);
  const card = await tabToCard(page);
  await keyboardStart(page, card);
  await page.keyboard.press("ArrowRight");
  await keyboardOver(page, "card-3");
  await keyboardDrop(page);
  await expect.poll(() => cardIds(page, "col-discovery")).toEqual(["card-1", "card-3"]);
  await expect(card).toBeFocused();
  expect(saves).toHaveLength(1);
  expect(saves[0].columns.map((column) => column.cardIds)).toEqual([["card-2"], ["card-1", "card-3"], ["card-4", "card-5"], ["card-6"], ["card-7", "card-8"]]);
  await page.reload();
  await expect.poll(() => cardIds(page, "col-discovery")).toEqual(["card-1", "card-3"]);
});

test("keyboard moves left into a populated column and persists its exact order", async ({ page }) => {
  const saves = collectSaves(page);
  const card = await tabToCard(page, "card-3");
  await keyboardStart(page, card, "Enter");
  await page.keyboard.press("ArrowLeft");
  await keyboardOver(page, "card-1");
  await keyboardDrop(page, "Enter");
  await expect.poll(() => cardIds(page, "col-backlog")).toEqual(["card-3", "card-1", "card-2"]);
  expect(saves).toHaveLength(1);
  expect(saves[0].columns[0].cardIds).toEqual(["card-3", "card-1", "card-2"]);
  expect(saves[0].columns[1].cardIds).toEqual([]);
  await expect(card).toBeFocused();
  await page.reload();
  await expect.poll(() => cardIds(page, "col-backlog")).toEqual(["card-3", "card-1", "card-2"]);
});

test("keyboard reaches an empty column and saves without losing cards", async ({ page }) => {
  const fixture: BoardData = await (await page.request.get("/api/board")).json();
  fixture.columns[0].cardIds.push(...fixture.columns[1].cardIds);
  fixture.columns[1].cardIds = [];
  expect((await page.request.put("/api/board", { data: fixture })).ok()).toBe(true);
  await page.reload();
  const card = await tabToCard(page);
  const saves = collectSaves(page);
  await keyboardStart(page, card, "Enter");
  await test.info().attach("empty-column-geometry", {
    body: JSON.stringify(await page.locator('[data-testid^="column-"], [data-testid^="card-"], [data-testid="drag-overlay"]').evaluateAll((nodes) => ({
      viewport: { width: window.innerWidth, height: window.innerHeight },
      scroll: nodes[0].parentElement!.scrollLeft,
      rectangles: nodes.map((node) => ({ id: node.getAttribute("data-testid"), rect: node.getBoundingClientRect().toJSON() })),
    })), null, 2),
    contentType: "application/json",
  });
  await page.keyboard.press("ArrowRight");
  await keyboardOver(page, "col-discovery");
  await keyboardDrop(page, "Enter");
  await expect.poll(() => cardIds(page, "col-discovery")).toEqual(["card-1"]);
  expect(saves).toHaveLength(1);
  expect(saves[0].columns[0].cardIds).toEqual(["card-2", "card-3"]);
  expect(saves[0].columns[1].cardIds).toEqual(["card-1"]);
  expect(saves[0].columns.flatMap((column) => column.cardIds).sort()).toEqual(Object.keys(fixture.cards).sort());
  await expect(card).toBeFocused();
  await page.reload();
  await expect.poll(() => cardIds(page, "col-discovery")).toEqual(["card-1"]);
});

test("keyboard movement scrolls to a column initially outside the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 900 });
  const card = await tabToCard(page);
  const scroller = page.getByTestId("column-col-backlog").locator("..");
  const initialScroll = await scroller.evaluate((node) => node.scrollLeft);
  expect(initialScroll).toBe(0);
  const target = page.getByTestId("column-col-done");
  const initiallyVisible = await target.evaluate((node) => node.getBoundingClientRect().right <= node.parentElement!.getBoundingClientRect().right);
  expect(initiallyVisible).toBe(false);
  const saves = collectSaves(page);
  await keyboardStart(page, card);
  for (const id of ["card-3", "card-4", "card-6", "card-7"]) {
    await page.keyboard.press("ArrowRight");
    await keyboardOver(page, id);
  }
  await expect.poll(() => scroller.evaluate((node) => node.scrollLeft)).toBeGreaterThan(initialScroll);
  await keyboardDrop(page);
  await expect.poll(() => cardIds(page, "col-done")).toEqual(["card-1", "card-7", "card-8"]);
  expect(saves).toHaveLength(1);
  expect(saves[0].columns[4].cardIds).toEqual(["card-1", "card-7", "card-8"]);
  await expect(card).toBeFocused();
  await page.reload();
  await expect.poll(() => cardIds(page, "col-done")).toEqual(["card-1", "card-7", "card-8"]);
});

test("keyboard Escape removes the overlay without saving and permits another drag", async ({ page }) => {
  const original = await (await page.request.get("/api/board")).json();
  const saves = collectSaves(page);
  const card = await tabToCard(page);
  await keyboardStart(page, card);
  await page.keyboard.press("ArrowRight");
  await keyboardOver(page, "card-3");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("drag-overlay")).toHaveCount(0);
  await expect(card).toBeFocused();
  expect(saves).toHaveLength(0);
  expect(await (await page.request.get("/api/board")).json()).toEqual(original);
  await expect.poll(() => cardIds(page, "col-backlog")).toEqual(["card-1", "card-2"]);
  await keyboardStart(page, card);
  await page.keyboard.press("ArrowDown");
  await keyboardOver(page, "card-2");
  await keyboardDrop(page);
  expect(saves).toHaveLength(1);
});

for (const key of ["Space", "Enter"]) {
  test(`keyboard ${key} uses nested Edit/Delete and editor inputs without dragging`, async ({ page }) => {
    const saves = collectSaves(page);
    const card = await tabToCard(page);
    await page.keyboard.press("Tab");
    await expect(card.getByRole("button", { name: "Edit Align roadmap themes" })).toBeFocused();
    await page.keyboard.press(key);
    const title = card.getByLabel("Card title");
    await expect(title).toBeVisible();
    await expect(page.getByTestId("drag-overlay")).toHaveCount(0);
    await tabTo(page, title);
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Keyboard");
    await page.keyboard.press("Space");
    await page.keyboard.type("title");
    await page.keyboard.press("Tab");
    await expect(card.getByLabel("Card details")).toBeFocused();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("First line");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Second line");
    expect(saves).toHaveLength(0);
    await expect(page.getByTestId("drag-overlay")).toHaveCount(0);
    await page.keyboard.press("Tab");
    await expect(card.getByRole("button", { name: "Save", exact: true })).toBeFocused();
    await keyboardDrop(page, key);
    await expect(card).toContainText("Keyboard title");
    expect(saves[0].cards["card-1"]).toEqual({ id: "card-1", title: "Keyboard title", details: "First line\nSecond line" });
    await tabTo(page, card.getByRole("button", { name: "Delete Keyboard title" }));
    await keyboardDrop(page, key);
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId("drag-overlay")).toHaveCount(0);
    expect(saves).toHaveLength(2);
    await page.reload();
    await expect(card).toHaveCount(0);
  });
}

for (const kind of ["chat", "logout"] as const) {
  test(`keyboard mutations stay locked during ${kind} save and request phases`, async ({ page }) => {
    const saveGate = deferred<void>();
    const requestGate = deferred<void>();
    const saves = collectSaves(page);
    let requested = false;
    await page.route("**/api/board", async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      if (saves.length === 1) await saveGate.promise;
      await route.fulfill({ response: await route.fetch() });
    });
    await page.route(`**/api/${kind}`, async (route) => {
      requested = true;
      await requestGate.promise;
      if (kind === "chat") await route.fulfill({ json: { reply: "Keyboard unlocked.", board: null } });
      else await route.fulfill({ status: 500, json: { detail: "Controlled logout failure" } });
    });
    const title = page.getByTestId("column-col-backlog").getByLabel("Column title");
    await title.fill("Keyboard checkpoint");
    await title.blur();
    await expect.poll(() => saves.length).toBe(1);
    if (kind === "chat") {
      await page.getByLabel("Chat message").fill("Hello");
      await page.getByRole("button", { name: "Send", exact: true }).click();
    } else await page.getByRole("button", { name: "Log out" }).click();
    await expect(title).toBeDisabled();
    const tryMove = async () => {
      await tabToCard(page);
      await page.keyboard.press("Space");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Space");
      await expect(page.getByTestId("drag-overlay")).toHaveCount(0);
      await expect.poll(() => cardIds(page, "col-backlog")).toEqual(["card-1", "card-2"]);
      expect(saves).toHaveLength(1);
    };
    await tryMove();
    expect(requested).toBe(false);
    saveGate.resolve(undefined);
    await expect.poll(() => requested).toBe(true);
    await expect(page.getByText(kind === "chat" ? "Waiting for the assistant..." : "Signing out...", { exact: true })).toBeVisible();
    await tryMove();
    requestGate.resolve(undefined);
    await expect(title).toBeEnabled();
    const card = await tabToCard(page);
    await keyboardStart(page, card);
    await page.keyboard.press("ArrowRight");
    await keyboardOver(page, "card-3");
    await keyboardDrop(page);
    expect(saves).toHaveLength(2);
    expect(saves[1].columns[0].title).toBe("Keyboard checkpoint");
    expect(saves[1].columns[1].cardIds).toEqual(["card-1", "card-3"]);
    await page.reload();
    await expect.poll(() => cardIds(page, "col-discovery")).toEqual(["card-1", "card-3"]);
  });

  test(`${kind} invalidates a keyboard drag whose drop arrives after unlock`, async ({ page }) => {
    const gate = deferred<void>();
    const saves = collectSaves(page);
    await page.route(`**/api/${kind}`, async (route) => {
      await gate.promise;
      if (kind === "chat") await route.fulfill({ json: { reply: "Keyboard unlocked.", board: null } });
      else await route.fulfill({ status: 500, json: { detail: "Controlled logout failure" } });
    });
    await page.getByLabel("Chat message").fill("Hello");
    const card = await tabToCard(page);
    await keyboardStart(page, card);
    await page.keyboard.press("ArrowRight");
    await keyboardOver(page, "card-3");
    // Acquire the board lock while the sensor still owns the keyboard gesture.
    if (kind === "chat") await page.getByLabel("Chat message").evaluate((node) => node.closest("form")!.requestSubmit());
    else await page.getByRole("button", { name: "Log out" }).evaluate((node) => (node as HTMLButtonElement).click());
    const title = page.getByTestId("column-col-backlog").getByLabel("Column title");
    await expect(title).toBeDisabled();
    await expect(page.getByTestId("drag-overlay")).toHaveCount(0);
    gate.resolve(undefined);
    await expect(title).toBeEnabled();
    await page.keyboard.press("Space");
    await expect(card).not.toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => cardIds(page, "col-backlog")).toEqual(["card-1", "card-2"]);
    expect(saves).toHaveLength(0);
    await tabToCard(page);
    await keyboardStart(page, card);
    await page.keyboard.press("ArrowRight");
    await keyboardOver(page, "card-3");
    await keyboardDrop(page);
    expect(saves).toHaveLength(1);
  });
}
