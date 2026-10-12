import { useEffect, useRef, useState, type SubmitEvent } from "react";
import clsx from "clsx";
import type { ChatMessage } from "@/lib/api";
import { BoardOperationError } from "@/lib/boardOperation";

type ChatSidebarProps = {
  // Resolves with the assistant's reply; rejects if the request failed.
  onSend: (message: string, history: ChatMessage[]) => Promise<string>;
  disabled?: boolean;
};

export const ChatSidebar = ({ onSend, disabled = false }: ChatSidebarProps) => {
  const [isOpen, setIsOpen] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef(false);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const message = input.trim();
    if (!message || disabled || pendingRef.current) {
      return;
    }
    const history = messages;
    pendingRef.current = true;
    setMessages([...history, { role: "user", content: message }]);
    setInput("");
    setError("");
    setIsLoading(true);
    try {
      const reply = await onSend(message, history);
      setMessages((prev) => [...prev, { role: "assistant", content: reply }]);
    } catch (failure) {
      setError(failure instanceof BoardOperationError ? failure.message : "Could not reach the server. Please try again.");
    } finally {
      pendingRef.current = false;
      setIsLoading(false);
    }
  };

  if (!isOpen) {
    return (
      <aside className="sticky top-0 flex h-screen shrink-0 items-start border-l border-[var(--stroke)] bg-white/80 p-3 backdrop-blur">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open chat"
          className="rounded-full bg-[var(--primary-blue)] px-3 py-2 text-xs font-semibold uppercase tracking-wide text-white transition hover:brightness-110"
        >
          AI
        </button>
      </aside>
    );
  }

  return (
    <aside
      aria-label="AI chat"
      className="sticky top-0 flex h-screen w-full shrink-0 flex-col border-l border-[var(--stroke)] bg-white/80 backdrop-blur lg:w-[360px]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--stroke)] px-5 py-4">
        <div>
          <div className="h-1.5 w-8 rounded-full bg-[var(--accent-yellow)]" />
          <h2 className="mt-2 font-display text-lg font-semibold text-[var(--navy-dark)]">
            AI assistant
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen(false)}
          aria-label="Close chat"
          className="rounded-full border border-[var(--stroke)] px-3 py-1 text-xs font-semibold uppercase tracking-wide text-[var(--gray-text)] transition hover:text-[var(--navy-dark)]"
        >
          Hide
        </button>
      </div>

      <div ref={listRef} className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
        {messages.length === 0 && (
          <p className="text-sm leading-6 text-[var(--gray-text)]">
            Ask me to create, edit or move cards, for example: &quot;Move Design card layout to
            Review&quot;.
          </p>
        )}
        {messages.map((message, index) => (
          <p
            key={index}
            data-testid={`chat-${message.role}`}
            className={clsx(
              "max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm leading-6",
              message.role === "user"
                ? "self-end bg-[var(--primary-blue)] text-white"
                : "self-start bg-[var(--surface)] text-[var(--navy-dark)]"
            )}
          >
            {message.content}
          </p>
        ))}
        {isLoading && (
          <p className="self-start animate-pulse text-sm font-semibold text-[var(--gray-text)]">
            Thinking...
          </p>
        )}
        {error && (
          <p className="self-start text-sm font-semibold text-[var(--secondary-purple)]">{error}</p>
        )}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2 border-t border-[var(--stroke)] px-5 py-4">
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          aria-label="Chat message"
          placeholder="Ask the AI..."
          disabled={disabled || isLoading}
          className="min-w-0 flex-1 rounded-xl border border-[var(--stroke)] bg-white px-3 py-2 text-sm text-[var(--navy-dark)] outline-none transition focus:border-[var(--primary-blue)] disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={disabled || isLoading || !input.trim()}
          className="rounded-full bg-[var(--secondary-purple)] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white transition hover:brightness-110 disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </aside>
  );
};
