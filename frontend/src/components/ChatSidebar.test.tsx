import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatSidebar } from "@/components/ChatSidebar";

const send = async (text: string) => {
  await userEvent.type(screen.getByLabelText("Chat message"), text);
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
};

describe("ChatSidebar", () => {
  it("shows the user message and the assistant reply", async () => {
    const onSend = vi.fn().mockResolvedValue("Done, I added it.");
    render(<ChatSidebar onSend={onSend} />);
    await send("Add a card");

    expect(screen.getByTestId("chat-user")).toHaveTextContent("Add a card");
    expect(await screen.findByTestId("chat-assistant")).toHaveTextContent("Done, I added it.");
    expect(onSend).toHaveBeenCalledWith("Add a card", []);
    expect(screen.getByLabelText("Chat message")).toHaveValue("");
  });

  it("sends the earlier conversation as history", async () => {
    const onSend = vi.fn().mockResolvedValueOnce("First reply").mockResolvedValueOnce("Second reply");
    render(<ChatSidebar onSend={onSend} />);
    await send("First");
    await screen.findByText("First reply");
    await send("Second");

    expect(onSend).toHaveBeenLastCalledWith("Second", [
      { role: "user", content: "First" },
      { role: "assistant", content: "First reply" },
    ]);
  });

  it("shows a loading indicator and disables input while waiting", async () => {
    let resolve!: (reply: string) => void;
    const onSend = vi.fn(() => new Promise<string>((r) => (resolve = r)));
    render(<ChatSidebar onSend={onSend} />);
    await send("Hello");

    expect(screen.getByText("Thinking...")).toBeInTheDocument();
    expect(screen.getByLabelText("Chat message")).toBeDisabled();

    resolve("Hi");
    expect(await screen.findByText("Hi")).toBeInTheDocument();
    expect(screen.queryByText("Thinking...")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Chat message")).toBeEnabled();
  });

  it("shows an error when the request fails", async () => {
    const onSend = vi.fn().mockRejectedValue(new Error("network"));
    render(<ChatSidebar onSend={onSend} />);
    await send("Hello");

    expect(await screen.findByText(/could not reach the server/i)).toBeInTheDocument();
    expect(screen.queryByTestId("chat-assistant")).not.toBeInTheDocument();
  });

  it("does not send an empty message", async () => {
    const onSend = vi.fn();
    render(<ChatSidebar onSend={onSend} />);
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Chat message"), "   {enter}");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("collapses and reopens, keeping the conversation", async () => {
    const onSend = vi.fn().mockResolvedValue("Reply");
    render(<ChatSidebar onSend={onSend} />);
    await send("Hello");
    await screen.findByText("Reply");

    await userEvent.click(screen.getByRole("button", { name: "Close chat" }));
    expect(screen.queryByLabelText("Chat message")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Open chat" }));
    await waitFor(() => expect(screen.getByText("Reply")).toBeInTheDocument());
  });
});
