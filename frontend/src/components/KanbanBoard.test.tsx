import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KanbanBoard } from "@/components/KanbanBoard";
import type { BoardData } from "@/lib/kanban";
import { seedBoard } from "@/test/seedBoard";

const mockApi = ({
  boardStatus = 200,
  saveStatus = 200,
  chatResponse = { reply: "OK", board: null as BoardData | null },
} = {}) => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/chat") {
      return { ok: true, status: 200, json: async () => chatResponse };
    }
    const status = init?.method === "PUT" ? saveStatus : boardStatus;
    return { ok: status < 400, status, json: async () => structuredClone(seedBoard) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const savedBoards = (fetchMock: ReturnType<typeof mockApi>): BoardData[] =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === "PUT")
    .map(([, init]) => JSON.parse(init!.body as string));

const lastSaved = (fetchMock: ReturnType<typeof mockApi>) => savedBoards(fetchMock).at(-1)!;

const renderBoard = async (onLogout = async () => {}, onSessionExpired = () => {}) => {
  render(<KanbanBoard onLogout={onLogout} onSessionExpired={onSessionExpired} />);
  await screen.findAllByTestId(/column-/i);
};

const getFirstColumn = () => screen.getAllByTestId(/column-/i)[0];

describe("KanbanBoard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows a loading state, then the board from the API", async () => {
    const fetchMock = mockApi();
    render(<KanbanBoard onLogout={async () => {}} onSessionExpired={() => {}} />);
    expect(screen.getByText("Loading board...")).toBeInTheDocument();
    expect(await screen.findAllByTestId(/column-/i)).toHaveLength(5);
    expect(fetchMock).toHaveBeenCalledWith("/api/board");
  });

  it("saves a column rename on blur, not on each keystroke", async () => {
    const fetchMock = mockApi();
    await renderBoard();
    const input = within(getFirstColumn()).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.type(input, "New Name");
    expect(input).toHaveValue("New Name");
    expect(savedBoards(fetchMock)).toHaveLength(0);

    await userEvent.tab();
    await waitFor(() => expect(savedBoards(fetchMock)).toHaveLength(1));
    expect(lastSaved(fetchMock).columns[0].title).toBe("New Name");
  });

  it("adds and removes a card, saving each change", async () => {
    const fetchMock = mockApi();
    await renderBoard();
    const column = getFirstColumn();
    await userEvent.click(within(column).getByRole("button", { name: /add a card/i }));
    await userEvent.type(within(column).getByPlaceholderText(/card title/i), "New card");
    await userEvent.type(within(column).getByPlaceholderText(/details/i), "Notes");
    await userEvent.click(within(column).getByRole("button", { name: /add card/i }));

    expect(within(column).getByText("New card")).toBeInTheDocument();
    await waitFor(() => expect(savedBoards(fetchMock)).toHaveLength(1));
    const added = lastSaved(fetchMock);
    const newId = added.columns[0].cardIds[2];
    expect(added.cards[newId]).toEqual({ id: newId, title: "New card", details: "Notes" });

    await userEvent.click(within(column).getByRole("button", { name: /delete new card/i }));
    expect(within(column).queryByText("New card")).not.toBeInTheDocument();
    await waitFor(() => expect(savedBoards(fetchMock)).toHaveLength(2));
    const removed = lastSaved(fetchMock);
    expect(removed.cards[newId]).toBeUndefined();
    expect(removed.columns[0].cardIds).toEqual(["card-1", "card-2"]);
  });

  it("edits a card and saves it", async () => {
    const fetchMock = mockApi();
    await renderBoard();
    const card = screen.getByTestId("card-card-1");
    await userEvent.click(within(card).getByRole("button", { name: /edit align roadmap themes/i }));

    const titleInput = within(card).getByLabelText("Card title");
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, "Updated title");
    const detailsInput = within(card).getByLabelText("Card details");
    await userEvent.clear(detailsInput);
    await userEvent.type(detailsInput, "Updated details");
    await userEvent.click(within(card).getByRole("button", { name: /save/i }));

    expect(within(card).getByText("Updated title")).toBeInTheDocument();
    expect(within(card).getByText("Updated details")).toBeInTheDocument();
    expect(within(card).queryByLabelText("Card title")).not.toBeInTheDocument();
    await waitFor(() => expect(savedBoards(fetchMock)).toHaveLength(1));
    expect(lastSaved(fetchMock).cards["card-1"]).toEqual({
      id: "card-1",
      title: "Updated title",
      details: "Updated details",
    });
  });

  it("cancels a card edit without saving", async () => {
    const fetchMock = mockApi();
    await renderBoard();
    const card = screen.getByTestId("card-card-1");
    await userEvent.click(within(card).getByRole("button", { name: /edit align roadmap themes/i }));

    const titleInput = within(card).getByLabelText("Card title");
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, "Discarded");
    await userEvent.click(within(card).getByRole("button", { name: /cancel/i }));

    expect(within(card).getByText("Align roadmap themes")).toBeInTheDocument();
    expect(within(card).queryByText("Discarded")).not.toBeInTheDocument();
    expect(savedBoards(fetchMock)).toHaveLength(0);
  });

  it("calls onLogout from the header button", async () => {
    mockApi();
    const onLogout = vi.fn(async () => {});
    await renderBoard(onLogout);
    await userEvent.click(screen.getByRole("button", { name: /log out/i }));
    expect(onLogout).toHaveBeenCalled();
  });

  it("expires the session directly on load", async () => {
    mockApi({ boardStatus: 401 });
    const onLogout = vi.fn();
    const onSessionExpired = vi.fn();
    render(<KanbanBoard onLogout={onLogout} onSessionExpired={onSessionExpired} />);
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce());
    expect(onLogout).not.toHaveBeenCalled();
  });

  it("expires the session directly when a save returns 401", async () => {
    mockApi({ saveStatus: 401 });
    const onLogout = vi.fn();
    const onSessionExpired = vi.fn();
    await renderBoard(onLogout, onSessionExpired);
    await userEvent.click(screen.getByRole("button", { name: /delete align roadmap themes/i }));
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce());
    expect(onLogout).not.toHaveBeenCalled();
  });

  it("shows an error when a save fails", async () => {
    mockApi({ saveStatus: 500 });
    await renderBoard();
    await userEvent.click(screen.getByRole("button", { name: /delete align roadmap themes/i }));
    expect(await screen.findByText(/could not reach the server/i)).toBeInTheDocument();
  });

  it("does not send chat after the latest save failed", async () => {
    const fetchMock = mockApi({ saveStatus: 500 });
    await renderBoard();
    await userEvent.click(screen.getByRole("button", { name: /delete align roadmap themes/i }));
    await screen.findByText(/could not reach the server/i);
    await userEvent.type(screen.getByLabelText("Chat message"), "Move a card");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/message was not sent/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/chat")).toBe(false);
  });

  it("shows the board returned by the AI without saving it again", async () => {
    const aiBoard = structuredClone(seedBoard);
    aiBoard.cards["card-ai"] = { id: "card-ai", title: "From the AI", details: "Added in chat" };
    aiBoard.columns[1].cardIds.push("card-ai");
    const fetchMock = mockApi({ chatResponse: { reply: "Added it.", board: aiBoard } });
    await renderBoard();

    await userEvent.type(screen.getByLabelText("Chat message"), "Add a card");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Added it.")).toBeInTheDocument();
    const discovery = screen.getByTestId("column-col-discovery");
    expect(within(discovery).getByText("From the AI")).toBeInTheDocument();
    expect(savedBoards(fetchMock)).toHaveLength(0);
    const chatCall = fetchMock.mock.calls.find(([url]) => url === "/api/chat")!;
    expect(JSON.parse(chatCall[1]!.body as string)).toEqual({ message: "Add a card", history: [] });
  });

  it("keeps the board when the AI only replies", async () => {
    mockApi({ chatResponse: { reply: "You have 8 cards.", board: null } });
    await renderBoard();
    await userEvent.type(screen.getByLabelText("Chat message"), "How many cards?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("You have 8 cards.")).toBeInTheDocument();
    expect(screen.getByTestId("card-card-1")).toBeInTheDocument();
  });
});
