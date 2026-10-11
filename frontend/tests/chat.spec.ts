import { expect, test } from "@playwright/test";
import { seedBoard } from "../src/test/seedBoard";
import { signInWithSeedBoard } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signInWithSeedBoard(page);
});

test("chat reply with a board updates the board without reload", async ({ page }) => {
  const aiBoard = structuredClone(seedBoard);
  aiBoard.cards["card-ai"] = { id: "card-ai", title: "Card from chat", details: "Added by the AI." };
  aiBoard.columns[3].cardIds.push("card-ai");
  aiBoard.columns[0].cardIds = ["card-2"];
  aiBoard.columns[4].cardIds.unshift("card-1");

  const requests: unknown[] = [];
  await page.route("**/api/chat", async (route) => {
    requests.push(route.request().postDataJSON());
    const saved = await page.request.put("/api/board", { data: aiBoard });
    expect(saved.ok()).toBe(true);
    await route.fulfill({ json: { reply: "Added a card and moved one to Done.", board: aiBoard } });
  });

  let loads = 0;
  page.on("load", () => loads++);

  const chat = page.getByRole("complementary", { name: "AI chat" });
  await chat.getByLabel("Chat message").fill("Add a card to Review and finish the roadmap card");
  await chat.getByRole("button", { name: "Send" }).click();

  await expect(chat.getByText("Added a card and moved one to Done.")).toBeVisible();
  await expect(page.getByTestId("column-col-review").getByText("Card from chat")).toBeVisible();
  await expect(page.getByTestId("column-col-done").getByTestId("card-card-1")).toBeVisible();
  expect(loads).toBe(0);
  expect(requests).toEqual([
    { message: "Add a card to Review and finish the roadmap card", history: [] },
  ]);
});

test("chat sends the conversation history and keeps the board on a plain reply", async ({ page }) => {
  const requests: { message: string; history: unknown[] }[] = [];
  await page.route("**/api/chat", async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    await route.fulfill({ json: { reply: `Reply ${requests.length}`, board: null } });
  });

  const chat = page.getByRole("complementary", { name: "AI chat" });
  await chat.getByLabel("Chat message").fill("First question");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByText("Reply 1")).toBeVisible();
  await chat.getByLabel("Chat message").fill("Second question");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByText("Reply 2")).toBeVisible();

  expect(requests[1].history).toEqual([
    { role: "user", content: "First question" },
    { role: "assistant", content: "Reply 1" },
  ]);
  await expect(page.getByTestId("column-col-backlog").getByTestId("card-card-1")).toBeVisible();
});

test("chat sidebar can be hidden and reopened", async ({ page }) => {
  await page.getByRole("button", { name: "Close chat" }).click();
  await expect(page.getByLabel("Chat message")).toHaveCount(0);
  await page.getByRole("button", { name: "Open chat" }).click();
  await expect(page.getByLabel("Chat message")).toBeVisible();
});
