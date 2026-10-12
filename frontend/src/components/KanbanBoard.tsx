"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCorners,
  closestCenter,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { keyboardCoordinates } from "@/lib/keyboardCoordinates";
import { KanbanColumn } from "@/components/KanbanColumn";
import { KanbanCardPreview } from "@/components/KanbanCardPreview";
import { ChatSidebar } from "@/components/ChatSidebar";
import { ApiError, getBoard, saveBoard, sendChat, type ChatMessage } from "@/lib/api";
import { createId, moveCard, type BoardData } from "@/lib/kanban";
import { BoardOperationError } from "@/lib/boardOperation";

type Lifetime = { active: boolean };
type Operation = "chat" | "logout";

type KanbanBoardProps = {
  onLogout: () => Promise<void>;
  onSessionExpired: () => void;
};

export const KanbanBoard = ({ onLogout, onSessionExpired }: KanbanBoardProps) => {
  const [board, setBoard] = useState<BoardData | null>(null);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [authError, setAuthError] = useState("");
  const [operation, setOperation] = useState<Operation | null>(null);
  const [operationStatus, setOperationStatus] = useState("");
  const [pendingSaves, setPendingSaves] = useState(0);
  const [expired, setExpired] = useState(false);
  const lifetime = useRef<Lifetime | null>(null);
  const latestBoard = useRef<BoardData | null>(null);
  const acknowledgedBoard = useRef<BoardData | null>(null);
  const lastEnqueuedBoard = useRef<BoardData | null>(null);
  const operationRef = useRef<Operation | null>(null);
  const pendingSavesRef = useRef(0);
  const editingCards = useRef(new Set<string>());
  const activeDrag = useRef<string | null>(null);
  const keyboardDrag = useRef(false);
  // Saves run one after another so an older board never overwrites a newer one.
  const saveQueue = useRef(Promise.resolve());

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: (event, args) => keyboardCoordinates(event, args, latestBoard.current?.columns ?? []),
    })
  );

  const expireSession = useCallback((owner: Lifetime, failure: unknown) => {
    if (!owner.active || !(failure instanceof ApiError) || failure.status !== 401) return false;
    owner.active = false;
    setExpired(true);
    onSessionExpired();
    return true;
  }, [onSessionExpired]);

  useEffect(() => {
    // Each setup owns a fresh marker, including Strict Mode's second setup.
    const owner = { active: true };
    lifetime.current = owner;
    getBoard().then((loaded) => {
      if (!owner.active) return;
      latestBoard.current = acknowledgedBoard.current = lastEnqueuedBoard.current = loaded;
      setBoard(loaded);
    }).catch((failure) => {
      if (!owner.active || expireSession(owner, failure)) return;
      setLoadError("Could not load the board. Reload to try again.");
    });
    return () => { owner.active = false; };
  }, [expireSession]);

  const canMutate = useCallback(() => Boolean(lifetime.current?.active && !operationRef.current), []);
  const handleEditingChange = useCallback((cardId: string, editing: boolean) => {
    if (editing && !canMutate()) return false;
    if (editing) editingCards.current.add(cardId);
    else editingCards.current.delete(cardId);
    return true;
  }, [canMutate]);

  if (!board) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <p className="text-sm font-semibold text-[var(--gray-text)]">
          {loadError || (expired ? "Your session expired. Sign in again." : "Loading board...")}
        </p>
      </main>
    );
  }

  // Only checkpoint preparation may enroll a save while an operation owns the lock.
  const persist = (next: BoardData, owner: Lifetime) => {
    lastEnqueuedBoard.current = next;
    pendingSavesRef.current += 1;
    setPendingSaves(pendingSavesRef.current);
    saveQueue.current = saveQueue.current.then(async () => {
      if (!owner.active) return;
      try {
        await saveBoard(next);
        if (!owner.active) return;
        acknowledgedBoard.current = next;
        if (latestBoard.current === next) setSaveError("");
      } catch (failure) {
        if (!owner.active || expireSession(owner, failure)) return;
        setSaveError("Could not reach the server to save your changes. Retry save, or reload to return to stored data and lose unsaved edits.");
      } finally {
        if (owner.active) {
          pendingSavesRef.current -= 1;
          setPendingSaves(pendingSavesRef.current);
        }
      }
    });
  };

  const update = (next: BoardData) => {
    if (!canMutate()) return false;
    latestBoard.current = next;
    setBoard(next);
    persist(next, lifetime.current!);
    return true;
  };

  const savePendingRename = () => {
    const next = latestBoard.current;
    if (!canMutate() || !next || next === lastEnqueuedBoard.current || next === acknowledgedBoard.current) return;
    persist(next, lifetime.current!);
  };

  const retrySave = () => {
    const next = latestBoard.current;
    if (!canMutate() || pendingSavesRef.current || !next || next === acknowledgedBoard.current) return;
    persist(next, lifetime.current!);
  };

  const handleDragStart = (event: DragStartEvent) => {
    if (!canMutate()) return;
    keyboardDrag.current = event.activatorEvent instanceof KeyboardEvent;
    activeDrag.current = event.active.id as string;
    setActiveCardId(activeDrag.current);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    const validDrag = activeDrag.current === active.id;
    activeDrag.current = null;
    setActiveCardId(null);

    if (!canMutate() || !validDrag || !over || active.id === over.id) {
      return;
    }

    const current = latestBoard.current!;
    update({
      ...current,
      columns: moveCard(current.columns, active.id as string, over.id as string),
    });
  };

  // Typing only updates the screen; the title is saved when the input loses focus.
  const handleRenameColumn = (columnId: string, title: string) => {
    if (!canMutate()) return;
    const current = latestBoard.current!;
    const next = {
      ...current,
      columns: current.columns.map((column) =>
        column.id === columnId ? { ...column, title } : column
      ),
    };
    latestBoard.current = next;
    setBoard(next);
  };

  const handleAddCard = (columnId: string, title: string, details: string) => {
    if (!canMutate()) return false;
    const current = latestBoard.current!;
    const id = createId("card");
    return update({
      ...current,
      cards: {
        ...current.cards,
        [id]: { id, title, details: details || "No details yet." },
      },
      columns: current.columns.map((column) =>
        column.id === columnId
          ? { ...column, cardIds: [...column.cardIds, id] }
          : column
      ),
    });
  };

  const handleEditCard = (cardId: string, title: string, details: string) => {
    if (!canMutate()) return false;
    const current = latestBoard.current!;
    return update({
      ...current,
      cards: {
        ...current.cards,
        [cardId]: { id: cardId, title, details: details || "No details yet." },
      },
    });
  };

  const handleDeleteCard = (columnId: string, cardId: string) => {
    if (!canMutate()) return;
    const current = latestBoard.current!;
    update({
      ...current,
      cards: Object.fromEntries(
        Object.entries(current.cards).filter(([id]) => id !== cardId)
      ),
      columns: current.columns.map((column) =>
        column.id === columnId
          ? { ...column, cardIds: column.cardIds.filter((id) => id !== cardId) }
          : column
      ),
    });
  };

  const acquireOperation = (kind: Operation) => {
    const owner = lifetime.current!;
    if (!owner.active || operationRef.current) throw new BoardOperationError("Another operation is in progress. Please wait.");
    operationRef.current = kind;
    setOperation(kind);
    activeDrag.current = null;
    setActiveCardId(null);
    return owner;
  };

  const checkpoint = async (kind: Operation, owner: Lifetime) => {
    setOperationStatus(kind === "chat" ? "Saving changes before chat..." : "Saving changes before signing out...");
    const snapshot = latestBoard.current!;
    if (snapshot !== acknowledgedBoard.current && snapshot !== lastEnqueuedBoard.current) persist(snapshot, owner);
    const capturedQueue = saveQueue.current;
    await capturedQueue;
    if (!owner.active) throw new BoardOperationError("Your session ended. Unsaved changes were not confirmed saved.");
    if (acknowledgedBoard.current !== snapshot) {
      throw new BoardOperationError(kind === "chat" ? "Your message was not sent. Retry save before using chat." : "You are still signed in. Retry save before signing out.");
    }
  };

  const releaseOperation = (owner: Lifetime) => {
    if (!owner.active) return;
    operationRef.current = null;
    setOperation(null);
    setOperationStatus("");
  };

  const handleChat = async (message: string, history: ChatMessage[]) => {
    const owner = acquireOperation("chat");
    try {
      if (editingCards.current.size) throw new BoardOperationError("Save or cancel the open card edit before using chat.");
      await checkpoint("chat", owner);
      setOperationStatus("Waiting for the assistant...");
      const result = await sendChat(message, history);
      if (!owner.active) throw new BoardOperationError("Your session ended.");
      if (result.board) {
        // The backend already persisted the returned AI board.
        latestBoard.current = acknowledgedBoard.current = lastEnqueuedBoard.current = result.board;
        setBoard(result.board);
        setSaveError("");
      }
      return result.reply;
    } catch (failure) {
      expireSession(owner, failure);
      throw failure;
    } finally {
      releaseOperation(owner);
    }
  };

  const handleLogout = async () => {
    if (!canMutate()) return;
    const owner = acquireOperation("logout");
    setAuthError("");
    try {
      await checkpoint("logout", owner);
      setOperationStatus("Signing out...");
      await onLogout();
    } catch (failure) {
      if (owner.active) setAuthError(failure instanceof BoardOperationError ? failure.message : "Could not sign out. Your board is still open. Please try again.");
    } finally {
      releaseOperation(owner);
    }
  };

  const activeCard = activeCardId ? board.cards[activeCardId] : null;
  const disabled = operation !== null || expired;
  const collisionDetection: CollisionDetection = (args) => {
    if (!keyboardDrag.current) return closestCorners(args);
    // Populated column wrappers must not compete with their individual cards.
    const populatedColumns = new Set(latestBoard.current!.columns.filter((column) => column.cardIds.length).map((column) => column.id));
    return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((container) => !populatedColumns.has(String(container.id))) });
  };

  return (
    <div className="relative flex flex-col overflow-clip lg:flex-row">
      <div className="pointer-events-none absolute left-0 top-0 h-[420px] w-[420px] -translate-x-1/3 -translate-y-1/3 rounded-full bg-[radial-gradient(circle,_rgba(32,157,215,0.25)_0%,_rgba(32,157,215,0.05)_55%,_transparent_70%)]" />
      <div className="pointer-events-none absolute bottom-0 right-0 h-[520px] w-[520px] translate-x-1/4 translate-y-1/4 rounded-full bg-[radial-gradient(circle,_rgba(117,57,145,0.18)_0%,_rgba(117,57,145,0.05)_55%,_transparent_75%)]" />

      <main className="relative mx-auto flex min-h-screen w-full min-w-0 max-w-[1500px] flex-col gap-10 px-6 pb-16 pt-12">
        <header className="flex flex-col gap-6 rounded-[32px] border border-[var(--stroke)] bg-white/80 p-8 shadow-[var(--shadow)] backdrop-blur">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.35em] text-[var(--gray-text)]">
                Single Board Kanban
              </p>
              <h1 className="mt-3 font-display text-4xl font-semibold text-[var(--navy-dark)]">
                Kanban Pilot
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-6 text-[var(--gray-text)]">
                Keep momentum visible. Rename columns, drag cards between stages,
                and capture quick notes without getting buried in settings.
              </p>
            </div>
            <div className="flex flex-col items-end gap-3">
              <button
                type="button"
                onClick={handleLogout}
                disabled={disabled}
                className="rounded-full border border-[var(--stroke)] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--gray-text)] transition hover:text-[var(--navy-dark)]"
              >
                Log out
              </button>
              <div className="rounded-2xl border border-[var(--stroke)] bg-[var(--surface)] px-5 py-4">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[var(--gray-text)]">
                  Focus
                </p>
                <p className="mt-2 text-lg font-semibold text-[var(--primary-blue)]">
                  One board. Five columns. Zero clutter.
                </p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {board.columns.map((column) => (
              <div
                key={column.id}
                className="flex items-center gap-2 rounded-full border border-[var(--stroke)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--navy-dark)]"
              >
                <span className="h-2 w-2 rounded-full bg-[var(--accent-yellow)]" />
                {column.title}
              </div>
            ))}
          </div>
        </header>

        {saveError && (
          <div className="rounded-2xl border border-[var(--secondary-purple)] bg-white px-5 py-3 text-sm text-[var(--secondary-purple)]">
            <p role="status">{saveError}</p>
            <button type="button" onClick={retrySave} disabled={disabled || pendingSaves > 0} className="mt-2 rounded-full bg-[var(--secondary-purple)] px-4 py-2 font-semibold text-white disabled:opacity-50">Retry save</button>
          </div>
        )}
        {authError && (
          <p
            role="status"
            className="rounded-2xl border border-[var(--secondary-purple)] bg-white px-5 py-3 text-sm font-semibold text-[var(--secondary-purple)]"
          >
            {authError}
          </p>
        )}
        {operationStatus && <p role="status" className="text-sm font-semibold text-[var(--primary-blue)]">{operationStatus}</p>}

        <DndContext
          sensors={sensors}
          collisionDetection={collisionDetection}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => { activeDrag.current = null; setActiveCardId(null); }}
        >
          <section className="grid auto-cols-[minmax(180px,1fr)] grid-flow-col gap-6 overflow-x-auto pb-2">
            {board.columns.map((column) => (
              <KanbanColumn
                key={column.id}
                column={column}
                cards={column.cardIds.map((cardId) => board.cards[cardId])}
                onRename={handleRenameColumn}
                onRenameDone={savePendingRename}
                onAddCard={handleAddCard}
                onDeleteCard={handleDeleteCard}
                onEditCard={handleEditCard}
                disabled={disabled}
                canMutate={canMutate}
                onEditingChange={handleEditingChange}
              />
            ))}
          </section>
          <DragOverlay>
            {activeCard ? (
              <div className="w-[260px]" data-testid="drag-overlay">
                <KanbanCardPreview card={activeCard} />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </main>
      <ChatSidebar onSend={handleChat} disabled={disabled} />
    </div>
  );
};
