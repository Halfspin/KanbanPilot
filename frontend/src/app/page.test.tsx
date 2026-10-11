import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Home from "./page";
import { seedBoard } from "@/test/seedBoard";
import { deferred } from "@/test/deferred";

const response = (status: number, body: unknown = {}) => ({ ok: status < 400, status, json: async () => body });
afterEach(() => vi.unstubAllGlobals());

it.each([500, "network"])("shows pending then a session-check error for %s", async (failure) => {
  const result = deferred<ReturnType<typeof response>>();
  vi.stubGlobal("fetch", vi.fn(() => result.promise));
  render(<Home />);
  expect(screen.getByText("Checking session...")).toBeInTheDocument();
  await act(async () => {
    if (failure === "network") result.reject(new TypeError("offline"));
    else result.resolve(response(failure as number));
  });
  expect(screen.getByText(/Could not check your session. Reload/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
});

it("shows login only for a confirmed signed-out session", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => response(401)));
  render(<Home />);
  expect(await screen.findByLabelText("Username")).toBeInTheDocument();
});

it.each([500, 401, "network"])("retains signed-in UI after logout %s and clears it only on success", async (failure) => {
  const signOut = deferred<ReturnType<typeof response>>();
  const fetchMock = vi.fn((url: string) => {
    if (url === "/api/me") return Promise.resolve(response(200, { username: "user" }));
    if (url === "/api/logout") return signOut.promise;
    return Promise.resolve(response(200, structuredClone(seedBoard)));
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<Home />);
  const button = await screen.findByText("Log out");
  fireEvent.click(button);
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/logout", { method: "POST" }));
  expect(screen.getByTestId("card-card-1")).toBeInTheDocument();
  await act(async () => {
    if (failure === "network") signOut.reject(new TypeError("offline"));
    else signOut.resolve(response(failure as number));
  });
  await screen.findByText(/Could not sign out/);
  expect(screen.getByTestId("card-card-1")).toBeInTheDocument();
  expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
  fetchMock.mockImplementation(async (url: string) => response(200, url === "/api/board" ? seedBoard : {}));
  fireEvent.click(button);
  await screen.findByLabelText("Username");
  expect(screen.queryByTestId("card-card-1")).not.toBeInTheDocument();
});

it("expires directly and permits signing in to a fresh board", async () => {
  const oldChat = deferred<ReturnType<typeof response>>();
  const fetchMock = vi.fn((url: string) => {
    if (url === "/api/me") return Promise.resolve(response(200, { username: "user" }));
    if (url === "/api/chat") return oldChat.promise;
    return Promise.resolve(response(200, structuredClone(seedBoard)));
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<Home />);
  await screen.findByTestId("card-card-1");
  // A protected chat expires this lifetime. Subsequent sign-in mounts a new board.
  const input = screen.getByLabelText("Chat message");
  fireEvent.change(input, { target: { value: "Hello" } });
  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/chat", expect.anything()));
  await act(async () => oldChat.resolve(response(401)));
  expect(await screen.findByLabelText("Username")).toBeInTheDocument();
  expect(screen.getByText(/Unsaved changes were not confirmed saved/)).toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url]) => url === "/api/logout")).toBe(false);
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: "user" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password" } });
  fireEvent.click(screen.getByText("Sign in"));
  await screen.findByTestId("card-card-1");
  expect(screen.queryByText(/Unsaved changes were not confirmed saved/)).not.toBeInTheDocument();
});

it.each([200, 500])("ignores an obsolete Strict Mode session result (%s)", async (status) => {
  const obsolete = deferred<ReturnType<typeof response>>();
  const fetchMock = vi.fn().mockReturnValueOnce(obsolete.promise).mockResolvedValue(response(401));
  vi.stubGlobal("fetch", fetchMock);
  render(<StrictMode><Home /></StrictMode>);
  await screen.findByLabelText("Username");
  await act(async () => obsolete.resolve(response(status, { username: "old" })));
  expect(screen.getByLabelText("Username")).toBeInTheDocument();
  expect(screen.queryByText(/Could not check your session/)).not.toBeInTheDocument();
});
