import { expect, test, type Page } from "@playwright/test";
import type { BoardData } from "../src/lib/kanban";
import { deferred } from "../src/test/deferred";
import { signInWithSeedBoard } from "./helpers";

const storedBoard = async (page: Page): Promise<BoardData> => {
  const result = await page.request.get("/api/board");
  expect(result.ok()).toBe(true);
  return result.json();
};
const signInAgain = async (page: Page) => {
  await page.getByLabel("Username").fill("user");
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);
};

test.beforeEach(async ({ page }) => { await signInWithSeedBoard(page); });

for (const kind of ["chat", "logout"] as const) {
  test(`${kind} waits for two saves and preserves the stored board`, async ({ page }) => {
    const releases = [deferred<void>(), deferred<void>()];
    const dependent = deferred<void>();
    const log: string[] = [];
    let puts = 0;
    let seenByDependent: BoardData | undefined;
    await page.route("**/api/board", async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      const index = puts++;
      log.push("PUT");
      await releases[index].promise;
      await route.fulfill({ response: await route.fetch() });
    });
    await page.route(`**/api/${kind}`, async (route) => {
      log.push(kind);
      seenByDependent = await storedBoard(page);
      await dependent.promise;
      if (kind === "logout") return route.fulfill({ response: await route.fetch() });
      // Simulate the backend's AI save before returning its board. This fixture
      // PUT is not a browser save and must not be counted as one.
      const aiBoard = structuredClone(seenByDependent);
      aiBoard.cards["card-1"].title = "Acknowledged AI edit";
      const saved = await page.request.put("/api/board", { data: aiBoard });
      expect(saved.ok()).toBe(true);
      await route.fulfill({ json: { reply: "Updated safely.", board: aiBoard } });
    });
    const column = page.getByTestId("column-col-backlog");
    const title = column.getByLabel("Column title");
    await column.getByText("Add a card", { exact: true }).click();
    const draft = column.getByPlaceholder("Card title");
    await draft.fill("Keep this draft");
    await title.fill("First edit");
    await title.blur();
    await expect.poll(() => puts).toBe(1);
    const secondTitle = page.getByTestId("column-col-discovery").getByLabel("Column title");
    await secondTitle.fill("Latest edit");
    await secondTitle.blur();
    if (kind === "chat") {
      await page.getByLabel("Chat message").fill("Edit safely");
      await page.getByRole("button", { name: "Send", exact: true }).click();
    } else await page.getByRole("button", { name: "Log out" }).click();

    await expect(title).toBeDisabled();
    await expect(draft).toBeDisabled();
    await expect(page.getByRole("button", { name: "Log out" })).toBeDisabled();
    expect(log).toEqual(["PUT"]);
    releases[0].resolve(undefined);
    await expect.poll(() => puts).toBe(2);
    expect(log).toEqual(["PUT", "PUT"]);
    expect((await storedBoard(page)).columns[0].title).toBe("First edit");
    releases[1].resolve(undefined);
    await expect.poll(() => log.length).toBe(3);
    await expect.poll(() => seenByDependent?.columns[1].title).toBe("Latest edit");
    expect(seenByDependent?.columns[0].title).toBe("First edit");
    await expect(title).toBeDisabled();
    await expect(draft).toHaveValue("Keep this draft");
    dependent.resolve(undefined);
    if (kind === "logout") {
      await expect(page.getByLabel("Username")).toBeVisible();
      await signInAgain(page);
      await expect(title).toHaveValue("First edit");
      await expect(secondTitle).toHaveValue("Latest edit");
    } else {
      await expect(page.getByText("Updated safely.")).toBeVisible();
      await expect(title).toBeEnabled();
      await expect(draft).toHaveValue("Keep this draft");
      await expect(page.getByTestId("card-card-1")).toContainText("Acknowledged AI edit");
      await page.reload();
      await expect(page.getByTestId("card-card-1")).toContainText("Acknowledged AI edit");
      await expect(title).toHaveValue("First edit");
      await expect(secondTitle).toHaveValue("Latest edit");
    }
    expect(puts).toBe(2);
  });

  test(`${kind} includes a focused rename without a late blur save`, async ({ page }) => {
    let puts = 0;
    const release = deferred<void>();
    let captured: BoardData | undefined;
    page.on("request", (request) => { if (request.method() === "PUT" && request.url().endsWith("/api/board")) puts++; });
    await page.route(`**/api/${kind}`, async (route) => {
      captured = await storedBoard(page);
      await release.promise;
      if (kind === "chat") await route.fulfill({ json: { reply: "Ready.", board: null } });
      else await route.fulfill({ response: await route.fetch() });
    });
    await page.getByLabel("Chat message").fill("Hello");
    const title = page.getByTestId("column-col-backlog").getByLabel("Column title");
    await title.fill("Focused rename");
    // Trigger the action with focus still on the title; no prior blur enrollment.
    if (kind === "chat") await page.getByLabel("Chat message").evaluate((node) => node.closest("form")!.requestSubmit());
    else await page.getByRole("button", { name: "Log out" }).evaluate((node) => (node as HTMLButtonElement).click());
    await expect.poll(() => captured?.columns[0].title).toBe("Focused rename");
    await expect(title).toBeDisabled();
    await title.dispatchEvent("blur");
    expect(puts).toBe(1);
    release.resolve(undefined);
    if (kind === "chat") {
      await expect(title).toBeEnabled();
      await title.focus();
      await title.blur();
    } else await expect(page.getByLabel("Username")).toBeVisible();
    expect(puts).toBe(1);
  });

  test(`${kind} refuses a failed save and recovers through Retry save`, async ({ page }) => {
    let puts = 0;
    let dependentCalls = 0;
    await page.route("**/api/board", async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      puts++;
      if (puts === 1) await route.fulfill({ status: 500, json: { detail: "save failed" } });
      else await route.continue();
    });
    await page.route(`**/api/${kind}`, async (route) => {
      dependentCalls++;
      if (kind === "chat") await route.fulfill({ json: { reply: "Saved before chat.", board: null } });
      else await route.continue();
    });
    const title = page.getByTestId("column-col-backlog").getByLabel("Column title");
    await title.fill("Retained after failure");
    await title.blur();
    const retry = page.getByRole("button", { name: "Retry save" });
    await expect(retry).toBeEnabled();
    const start = async () => {
      if (kind === "chat") {
        await page.getByLabel("Chat message").fill("Help");
        await page.getByRole("button", { name: "Send", exact: true }).click();
      } else await page.getByRole("button", { name: "Log out" }).click();
    };
    await start();
    await expect(page.getByText(kind === "chat" ? /message was not sent/ : /Retry save before signing out/)).toBeVisible();
    expect(dependentCalls).toBe(0);
    expect(puts).toBe(1);
    await expect(title).toHaveValue("Retained after failure");
    await retry.click();
    await expect(retry).toHaveCount(0);
    expect((await storedBoard(page)).columns[0].title).toBe("Retained after failure");
    await start();
    if (kind === "chat") await expect(page.getByText("Saved before chat.")).toBeVisible();
    else await expect(page.getByLabel("Username")).toBeVisible();
    expect(dependentCalls).toBe(1);
    expect(puts).toBe(2);
    await page.reload();
    if (kind === "logout") await signInAgain(page);
    await expect(title).toHaveValue("Retained after failure");
  });
}

for (const failure of ["server", "network"] as const) {
  test(`logout ${failure} failure retains an editor draft and permits retry`, async ({ page }) => {
    let calls = 0;
    await page.route("**/api/logout", async (route) => {
      calls++;
      if (calls > 1) return route.continue();
      if (failure === "network") await route.abort("failed");
      else await route.fulfill({ status: 500, json: { detail: "unavailable" } });
    });
    const card = page.getByTestId("card-card-1");
    await card.getByRole("button", { name: "Edit Align roadmap themes" }).click();
    const title = card.getByLabel("Card title");
    await title.fill("Draft survives logout failure");
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page.getByText(/Could not sign out/)).toBeVisible();
    await expect(title).toHaveValue("Draft survives logout failure");
    await expect(title).toBeEnabled();
    await expect(page.getByLabel("Username")).toHaveCount(0);
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page.getByLabel("Username")).toBeVisible();
    expect(calls).toBe(2);
  });
}

test("chat refuses an open card editor and preserves its draft", async ({ page }) => {
  let chats = 0;
  await page.route("**/api/chat", async (route) => {
    chats++;
    await route.fulfill({ json: { reply: "Ready.", board: null } });
  });
  const card = page.getByTestId("card-card-1");
  await card.getByRole("button", { name: "Edit Align roadmap themes" }).click();
  await card.getByLabel("Card title").fill("Unsubmitted card edit");
  await page.getByLabel("Chat message").fill("Move this card");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(/Save or cancel the open card edit/)).toBeVisible();
  expect(chats).toBe(0);
  await expect(card.getByLabel("Card title")).toHaveValue("Unsubmitted card edit");
  await card.getByText("Cancel", { exact: true }).click();
  await page.getByLabel("Chat message").fill("Try again");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Ready.")).toBeVisible();
  expect(chats).toBe(1);
});

test("a rejected chat unlocks mutations and a friendly reply permits another action", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/chat", async (route) => {
    calls++;
    if (calls === 1) await route.abort("failed");
    else await route.fulfill({ json: { reply: "The assistant is unavailable. Please try again.", board: null } });
  });
  await page.getByLabel("Chat message").fill("Hello");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Could not reach the server. Please try again.")).toBeVisible();
  const title = page.getByTestId("column-col-backlog").getByLabel("Column title");
  await expect(title).toBeEnabled();
  await title.fill("Edit after rejected chat");
  await title.blur();
  await page.getByLabel("Chat message").fill("Try again");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("The assistant is unavailable. Please try again.")).toBeVisible();
  await expect(title).toBeEnabled();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByLabel("Username")).toBeVisible();
  await signInAgain(page);
  await expect(title).toHaveValue("Edit after rejected chat");
});

test("locking chat invalidates a pointer drag through its late release", async ({ page }) => {
  const release = deferred<void>();
  let puts = 0;
  page.on("request", (request) => { if (request.method() === "PUT") puts++; });
  await page.route("**/api/chat", async (route) => {
    await release.promise;
    await route.fulfill({ json: { reply: "Unlocked.", board: null } });
  });
  await page.getByLabel("Chat message").fill("Hello");
  const card = page.getByTestId("card-card-1");
  const target = page.getByTestId("column-col-review");
  const box = await card.boundingBox();
  const destination = await target.boundingBox();
  if (!box || !destination) throw new Error("Missing drag coordinates");
  await page.mouse.move(box.x + box.width / 2, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + 20, { steps: 4 });
  await expect(card).toHaveClass(/opacity-60/);
  await page.getByLabel("Chat message").evaluate((node) => node.closest("form")!.requestSubmit());
  await expect(page.getByText("Waiting for the assistant...")).toBeVisible();
  await page.mouse.move(destination.x + destination.width / 2, destination.y + 120, { steps: 8 });
  release.resolve(undefined);
  await expect(page.getByText("Unlocked.")).toBeVisible();
  await page.mouse.up();
  await expect(page.getByTestId("column-col-backlog").getByTestId("card-card-1")).toBeVisible();
  expect(puts).toBe(0);
});

for (const endpoint of ["load", "save", "chat"] as const) {
  test(`protected ${endpoint} 401 expires directly without logout`, async ({ page }) => {
    let logouts = 0;
    page.on("request", (request) => { if (request.url().endsWith("/api/logout")) logouts++; });
    if (endpoint === "chat") {
      await page.route("**/api/chat", (route) => route.fulfill({ status: 401, json: {} }));
      await page.getByLabel("Chat message").fill("Hello");
      await page.getByRole("button", { name: "Send", exact: true }).click();
    } else {
      await page.route("**/api/board", (route) => {
        if (route.request().method() === (endpoint === "load" ? "GET" : "PUT")) return route.fulfill({ status: 401, json: {} });
        return route.continue();
      });
      if (endpoint === "load") await page.reload();
      else {
        const title = page.getByTestId("column-col-backlog").getByLabel("Column title");
        await title.fill("Not acknowledged");
        await title.blur();
      }
    }
    await expect(page.getByLabel("Username")).toBeVisible();
    await expect(page.getByText(/Unsaved changes were not confirmed saved/)).toBeVisible();
    expect(logouts).toBe(0);
    await page.unroute("**/api/board");
    await page.unroute("**/api/chat");
    await signInAgain(page);
    await expect(page.getByTestId("card-card-1")).toBeVisible();
  });
}
