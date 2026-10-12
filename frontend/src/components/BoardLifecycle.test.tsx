import { StrictMode, type ComponentProps } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import { KanbanBoard } from "./KanbanBoard";
import { logout } from "@/lib/api";
import type { BoardData } from "@/lib/kanban";
import { seedBoard } from "@/test/seedBoard";
import { deferred } from "@/test/deferred";

const drag = vi.hoisted(() => ({ handlers: {} as ComponentProps<typeof DndContext> }));
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return { ...actual, DndContext: (props: ComponentProps<typeof DndContext>) => {
    drag.handlers = props;
    return <actual.DndContext {...props} />;
  } };
});

type Reply = { reply: string; board: BoardData | null };
const response = (status = 200, body: unknown = {}) => ({ ok: status < 400, status, json: async () => body });

// Only successful PUT responses commit their captured snapshot to this server.
const server = () => {
  let stored = structuredClone(seedBoard);
  const log: string[] = [];
  const puts: { board: BoardData; result: ReturnType<typeof deferred<ReturnType<typeof response>>> }[] = [];
  const chats: ReturnType<typeof deferred<ReturnType<typeof response>>>[] = [];
  const logouts: ReturnType<typeof deferred<ReturnType<typeof response>>>[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    log.push(`${init?.method || "GET"} ${url}`);
    if (init?.method === "PUT") {
      const board: BoardData = JSON.parse(init.body as string);
      const result = deferred<ReturnType<typeof response>>();
      puts.push({ board, result });
      return result.promise.then((reply) => { if (reply.ok) stored = structuredClone(board); return reply; });
    }
    if (url === "/api/chat" || url === "/api/logout") {
      const result = deferred<ReturnType<typeof response>>();
      (url === "/api/chat" ? chats : logouts).push(result);
      return result.promise;
    }
    return Promise.resolve(response(200, structuredClone(stored)));
  }));
  return {
    log, puts, chats, logouts, stored: () => structuredClone(stored),
    save: async (index: number, status = 200) => act(async () => { puts[index].result.resolve(response(status)); }),
    chat: async (body: Reply = { reply: "Done.", board: null }, status = 200) => act(async () => {
      if (status < 400 && body.board) stored = structuredClone(body.board);
      chats.at(-1)!.resolve(response(status, body));
    }),
    signOut: async (status = 200) => act(async () => { logouts.at(-1)!.resolve(response(status)); }),
  };
};
const showBoard = async (onSessionExpired = vi.fn()) => {
  const view = render(<KanbanBoard onLogout={logout} onSessionExpired={onSessionExpired} />);
  await screen.findByTestId("column-col-backlog");
  return view;
};
const title = () => within(screen.getByTestId("column-col-backlog")).getByLabelText("Column title");
const rename = (value: string, blur = true) => {
  fireEvent.change(title(), { target: { value } });
  if (blur) fireEvent.blur(title());
};
const send = () => {
  const input = screen.getByLabelText("Chat message");
  fireEvent.change(input, { target: { value: "Help" } });
  fireEvent.submit(input.closest("form")!);
};
const start = (kind: "chat" | "logout") => kind === "chat" ? send() : fireEvent.click(screen.getByText("Log out"));
const finish = async (api: ReturnType<typeof server>, kind: "chat" | "logout") => {
  if (kind === "chat") await api.chat();
  else await api.signOut();
};

afterEach(() => vi.unstubAllGlobals());

describe.each(["chat", "logout"] as const)("%s checkpoint", (kind) => {
  it("guards same-tick operations and mutation callbacks before disabled controls render", async () => {
    const api = server();
    await showBoard();
    const column = screen.getByTestId("column-col-backlog");
    fireEvent.click(within(column).getByText("Add a card"));
    const draft = within(column).getByPlaceholderText("Card title");
    fireEvent.change(draft, { target: { value: "Draft" } });
    const chatInput = screen.getByLabelText("Chat message");
    fireEvent.change(chatInput, { target: { value: "Help" } });
    rename("Checkpoint", false);
    act(() => {
      if (kind === "chat") fireEvent.submit(chatInput.closest("form")!);
      else fireEvent.click(screen.getByText("Log out"));
      fireEvent.click(screen.getByText("Log out"));
      fireEvent.submit(chatInput.closest("form")!);
      fireEvent.change(title(), { target: { value: "Too late" } });
      fireEvent.blur(title());
      fireEvent.submit(draft.closest("form")!);
      fireEvent.click(within(column).getByText("Cancel"));
      fireEvent.click(screen.getByLabelText("Delete Align roadmap themes"));
      fireEvent.click(screen.getByLabelText("Edit Align roadmap themes"));
    });
    await waitFor(() => expect(api.puts).toHaveLength(1));
    expect(title()).toHaveValue("Checkpoint");
    expect(draft).toHaveValue("Draft");
    expect(screen.getByTestId("card-card-1")).toBeInTheDocument();
    expect(screen.queryByLabelText("Card title")).not.toBeInTheDocument();
    await api.save(0);
    await waitFor(() => expect(kind === "chat" ? api.chats : api.logouts).toHaveLength(1));
    expect(kind === "chat" ? api.logouts : api.chats).toHaveLength(0);
    await finish(api, kind);
    expect(api.puts).toHaveLength(1);
  });

  it("drains two ordered saves and locks mutations through both phases", async () => {
    const api = server();
    await showBoard();
    const column = screen.getByTestId("column-col-backlog");
    fireEvent.click(within(column).getByText("Add a card"));
    const draft = within(column).getByPlaceholderText("Card title");
    fireEvent.change(draft, { target: { value: "Unsubmitted draft" } });
    rename("First");
    const secondTitle = within(screen.getByTestId("column-col-discovery")).getByLabelText("Column title");
    fireEvent.change(secondTitle, { target: { value: "Latest" } });
    fireEvent.blur(secondTitle);
    start(kind);
    await waitFor(() => expect(api.puts).toHaveLength(1));

    const assertLocked = () => {
      expect(title()).toBeDisabled();
      expect(draft).toBeDisabled();
      for (const button of screen.getAllByRole("button", { name: /^(Edit|Delete|Add|Cancel|Log out|Send)/ })) expect(button).toBeDisabled();
      fireEvent.change(title(), { target: { value: "Blocked" } });
      fireEvent.blur(title());
      fireEvent.submit(draft.closest("form")!);
      fireEvent.click(screen.getByLabelText("Delete Align roadmap themes"));
      fireEvent.click(screen.getByLabelText("Edit Align roadmap themes"));
      fireEvent.click(within(column).getByText("Cancel"));
      fireEvent.click(screen.getByText("Log out"));
      fireEvent.submit(screen.getByLabelText("Chat message").closest("form")!);
      expect(title()).toHaveValue("First");
      expect(secondTitle).toHaveValue("Latest");
      expect(draft).toHaveValue("Unsubmitted draft");
      expect(screen.getByTestId("card-card-1")).toBeInTheDocument();
    };
    assertLocked();
    expect(api.chats).toHaveLength(0);
    expect(api.logouts).toHaveLength(0);
    await api.save(0);
    await waitFor(() => expect(api.puts).toHaveLength(2));
    expect(api.stored().columns[0].title).toBe("First");
    expect(api.chats).toHaveLength(0);
    expect(api.logouts).toHaveLength(0);
    await api.save(1);
    await waitFor(() => expect(kind === "chat" ? api.chats : api.logouts).toHaveLength(1));
    expect(api.stored().columns[0].title).toBe("First");
    expect(api.stored().columns[1].title).toBe("Latest");
    assertLocked();
    expect(api.puts).toHaveLength(2);
    await finish(api, kind);
    expect(title()).toBeEnabled();
    expect(draft).toHaveValue("Unsubmitted draft");
    expect(api.log).toEqual(["GET /api/board", "PUT /api/board", "PUT /api/board", `POST /api/${kind}`]);
  });

  it("includes an unblurred rename exactly once", async () => {
    const api = server();
    await showBoard();
    rename("Before blur", false);
    start(kind);
    fireEvent.blur(title());
    await waitFor(() => expect(api.puts).toHaveLength(1));
    await api.save(0);
    await waitFor(() => expect(kind === "chat" ? api.chats : api.logouts).toHaveLength(1));
    expect(api.stored().columns[0].title).toBe("Before blur");
    fireEvent.blur(title());
    await finish(api, kind);
    fireEvent.blur(title());
    expect(api.puts).toHaveLength(1);
  });

  it("blocks on failure, retains edits and recovers through one latest-snapshot retry", async () => {
    const api = server();
    await showBoard();
    rename("Retained");
    await waitFor(() => expect(api.puts).toHaveLength(1));
    start(kind);
    await api.save(0, 500);
    expect(await screen.findByText(kind === "chat" ? /message was not sent/ : /Retry save before signing out/)).toBeInTheDocument();
    expect(title()).toHaveValue("Retained");
    expect(title()).toBeEnabled();
    expect(api.chats).toHaveLength(0);
    expect(api.logouts).toHaveLength(0);
    // Neither unchanged blur nor another dependent operation implicitly retries.
    fireEvent.blur(title());
    start(kind);
    await waitFor(() => expect(title()).toBeEnabled());
    expect(api.puts).toHaveLength(1);
    const retry = screen.getByText("Retry save");
    fireEvent.click(retry);
    fireEvent.click(retry);
    await waitFor(() => expect(api.puts).toHaveLength(2));
    expect(retry).toBeDisabled();
    start(kind);
    expect(retry).toBeDisabled();
    fireEvent.click(retry);
    await api.save(1);
    await waitFor(() => expect(kind === "chat" ? api.chats : api.logouts).toHaveLength(1));
    expect(api.stored().columns[0].title).toBe("Retained");
    expect(screen.queryByText("Retry save")).not.toBeInTheDocument();
    await finish(api, kind);
  });
});

it("only a success for the entire latest board clears a save failure", async () => {
  const api = server();
  await showBoard();
  rename("Failed");
  await waitFor(() => expect(api.puts).toHaveLength(1));
  await api.save(0, 500);
  rename("Older success");
  rename("Latest failure");
  await waitFor(() => expect(api.puts).toHaveLength(2));
  await api.save(1);
  expect(screen.getByText("Retry save")).toBeInTheDocument();
  await waitFor(() => expect(api.puts).toHaveLength(3));
  await api.save(2, 500);
  expect(title()).toHaveValue("Latest failure");
  fireEvent.click(screen.getByLabelText("Delete Align roadmap themes"));
  await waitFor(() => expect(api.puts).toHaveLength(4));
  await api.save(3);
  expect(screen.queryByText("Retry save")).not.toBeInTheDocument();
  expect(api.stored().columns[0].title).toBe("Latest failure");
  expect(api.stored().cards["card-1"]).toBeUndefined();
  send();
  await waitFor(() => expect(api.chats).toHaveLength(1));
  await api.chat();
});

it("retains a failed retry and keeps chat and auth errors separate from save recovery", async () => {
  const api = server();
  await showBoard();
  rename("Retained");
  await waitFor(() => expect(api.puts).toHaveLength(1));
  await api.save(0, 500);
  send();
  await screen.findByText(/message was not sent/);
  fireEvent.click(screen.getByText("Log out"));
  await screen.findByText(/Retry save before signing out/);
  fireEvent.click(screen.getByText("Retry save"));
  await waitFor(() => expect(api.puts).toHaveLength(2));
  await act(async () => api.puts[1].result.reject(new TypeError("offline")));
  expect(title()).toHaveValue("Retained");
  expect(screen.getByText("Retry save")).toBeEnabled();
  fireEvent.click(screen.getByText("Retry save"));
  await waitFor(() => expect(api.puts).toHaveLength(3));
  await api.save(2);
  expect(screen.queryByText("Retry save")).not.toBeInTheDocument();
  expect(screen.getByText(/message was not sent/)).toBeInTheDocument();
  expect(screen.getByText(/Retry save before signing out/)).toBeInTheDocument();
});

it("refuses chat while any card editor is open without losing its draft", async () => {
  const api = server();
  await showBoard();
  const first = screen.getByTestId("card-card-1");
  const second = screen.getByTestId("card-card-2");
  fireEvent.click(within(first).getByText("Edit"));
  fireEvent.click(within(second).getByText("Edit"));
  fireEvent.change(within(first).getByLabelText("Card title"), { target: { value: "Draft" } });
  send();
  await screen.findByText(/Save or cancel the open card edit/);
  expect(within(first).getByLabelText("Card title")).toHaveValue("Draft");
  fireEvent.click(within(second).getByText("Cancel"));
  send();
  await waitFor(() => expect(screen.getByLabelText("Chat message")).toBeEnabled());
  expect(api.chats).toHaveLength(0);
  fireEvent.click(within(first).getByText("Save"));
  await waitFor(() => expect(api.puts).toHaveLength(1));
  await api.save(0);
  send();
  await waitFor(() => expect(api.chats).toHaveLength(1));
  await api.chat();
});

it.each([500, "network"])("keeps an open editor and unlocks after logout failure %s", async (failure) => {
  const api = server();
  await showBoard();
  const card = screen.getByTestId("card-card-1");
  fireEvent.click(within(card).getByText("Edit"));
  const input = within(card).getByLabelText("Card title");
  fireEvent.change(input, { target: { value: "Keep draft" } });
  rename("Pending");
  fireEvent.click(screen.getByText("Log out"));
  expect(input).toBeDisabled();
  fireEvent.submit(input.closest("form")!);
  fireEvent.click(within(card).getByText("Cancel"));
  await waitFor(() => expect(api.puts).toHaveLength(1));
  await api.save(0);
  await waitFor(() => expect(api.logouts).toHaveLength(1));
  expect(input).toBeDisabled();
  if (failure === "network") await act(async () => api.logouts[0].reject(new TypeError("offline")));
  else await api.signOut(failure as number);
  await screen.findByText(/Could not sign out/);
  expect(input).toHaveValue("Keep draft");
  expect(input).toBeEnabled();
  expect(api.puts).toHaveLength(1);
  fireEvent.click(screen.getByText("Log out"));
  await waitFor(() => expect(api.logouts).toHaveLength(2));
  await api.signOut();
  expect(screen.queryByText(/Could not sign out/)).not.toBeInTheDocument();
});

it.each(["reply", "friendly", "board", "http", "network"])("releases the chat lock for %s and acknowledges returned boards", async (outcome) => {
  const api = server();
  await showBoard();
  send();
  await waitFor(() => expect(api.chats).toHaveLength(1));
  if (outcome === "network") await act(async () => api.chats[0].reject(new TypeError("offline")));
  else if (outcome === "http") await api.chat(undefined, 500);
  else {
    const ai = structuredClone(seedBoard);
    ai.columns[0].title = "AI title";
    await api.chat({ reply: outcome === "friendly" ? "The assistant is unavailable. Please try again." : "Reply", board: outcome === "board" ? ai : null });
  }
  expect(title()).toBeEnabled();
  expect(screen.getByLabelText("Chat message")).toBeEnabled();
  expect(screen.getByText("Log out")).toBeEnabled();
  expect(api.puts).toHaveLength(0);
  if (outcome === "board") {
    expect(title()).toHaveValue("AI title");
    fireEvent.blur(title());
    fireEvent.click(screen.getByText("Log out"));
    await waitFor(() => expect(api.logouts).toHaveLength(1));
    expect(api.puts).toHaveLength(0);
    await api.signOut();
    rename("Manual after AI");
    await waitFor(() => expect(api.puts).toHaveLength(1));
    expect(api.puts[0].board.columns[0].title).toBe("Manual after AI");
    await api.save(0);
  }
});

it.each(["chat", "logout"] as const)("%s invalidates an active drag even if its end arrives after unlock", async (kind) => {
  const api = server();
  await showBoard();
  act(() => drag.handlers.onDragStart!({ active: { id: "card-1" } } as never));
  start(kind);
  await waitFor(() => expect(kind === "chat" ? api.chats : api.logouts).toHaveLength(1));
  act(() => drag.handlers.onDragEnd!({ active: { id: "card-1" }, over: { id: "col-review" } } as never));
  expect(api.puts).toHaveLength(0);
  await finish(api, kind);
  act(() => drag.handlers.onDragEnd!({ active: { id: "card-1" }, over: { id: "col-review" } } as never));
  expect(api.puts).toHaveLength(0);
  expect(within(screen.getByTestId("column-col-backlog")).getByTestId("card-card-1")).toBeInTheDocument();
});

it("cancel invalidates a late drag end without saving and a new drag can save", async () => {
  const api = server();
  await showBoard();
  act(() => drag.handlers.onDragStart!({ active: { id: "card-1" } } as never));
  act(() => drag.handlers.onDragCancel!({ active: { id: "card-1" } } as never));
  act(() => drag.handlers.onDragEnd!({ active: { id: "card-1" }, over: { id: "col-review" } } as never));
  expect(api.puts).toHaveLength(0);
  expect(within(screen.getByTestId("column-col-backlog")).getByTestId("card-card-1")).toBeInTheDocument();
  act(() => drag.handlers.onDragStart!({ active: { id: "card-1" } } as never));
  act(() => drag.handlers.onDragEnd!({ active: { id: "card-1" }, over: { id: "card-3" } } as never));
  await waitFor(() => expect(api.puts).toHaveLength(1));
  expect(api.puts[0].board.columns[1].cardIds).toEqual(["card-1", "card-3"]);
  await api.save(0);
});

it("expires once, skips unstarted PUTs and never starts a dependent logout", async () => {
  const api = server();
  const expired = vi.fn();
  await showBoard(expired);
  rename("One");
  rename("Two");
  fireEvent.click(screen.getByText("Log out"));
  await waitFor(() => expect(api.puts).toHaveLength(1));
  await api.save(0, 401);
  expect(expired).toHaveBeenCalledOnce();
  expect(api.puts).toHaveLength(1);
  expect(api.logouts).toHaveLength(0);
  expect(title()).toBeDisabled();
});

it("expires directly on chat 401", async () => {
  const api = server();
  const expired = vi.fn();
  await showBoard(expired);
  send();
  await waitFor(() => expect(api.chats).toHaveLength(1));
  await api.chat(undefined, 401);
  expect(expired).toHaveBeenCalledOnce();
  expect(api.logouts).toHaveLength(0);
});

it.each(["save success", "save 401", "chat board", "chat 401"])("ignores obsolete %s after a new board mounts", async (outcome) => {
  const api = server();
  const expired = vi.fn();
  const view = await showBoard(expired);
  if (outcome.startsWith("save")) { rename("Old"); rename("Never send"); await waitFor(() => expect(api.puts).toHaveLength(1)); }
  else { send(); await waitFor(() => expect(api.chats).toHaveLength(1)); }
  view.unmount();
  await showBoard(expired);
  if (outcome.startsWith("save")) await api.save(0, outcome.endsWith("401") ? 401 : 200);
  else {
    const oldBoard = structuredClone(seedBoard);
    oldBoard.columns[0].title = "Obsolete";
    await api.chat({ reply: "Old", board: oldBoard }, outcome.endsWith("401") ? 401 : 200);
  }
  expect(expired).not.toHaveBeenCalled();
  expect(title()).toHaveValue("Backlog");
  expect(api.puts).toHaveLength(outcome.startsWith("save") ? 1 : 0);
});

it.each([200, 401])("does not reactivate the obsolete Strict Mode load (%s)", async (status) => {
  const old = deferred<ReturnType<typeof response>>();
  const current = structuredClone(seedBoard);
  current.columns[0].title = "Current lifetime";
  const fetchMock = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue(response(200, current));
  vi.stubGlobal("fetch", fetchMock);
  const expired = vi.fn();
  render(<StrictMode><KanbanBoard onLogout={logout} onSessionExpired={expired} /></StrictMode>);
  await screen.findByTestId("column-col-backlog");
  await act(async () => old.resolve(response(status, seedBoard)));
  expect(title()).toHaveValue("Current lifetime");
  expect(expired).not.toHaveBeenCalled();
});
