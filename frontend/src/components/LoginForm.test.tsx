import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LoginForm } from "@/components/LoginForm";
import { deferred } from "@/test/deferred";

const mockFetch = (ok: boolean) => {
  const fetchMock = vi.fn().mockResolvedValue({ ok, status: ok ? 200 : 401 });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const signIn = async (password: string) => {
  await userEvent.type(screen.getByLabelText("Username"), "user");
  await userEvent.type(screen.getByLabelText("Password"), password);
  await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
};

describe("LoginForm", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the form", () => {
    render(<LoginForm onLogin={() => {}} />);
    expect(screen.getByLabelText("Username")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });

  it("submits credentials and calls onLogin", async () => {
    const fetchMock = mockFetch(true);
    const onLogin = vi.fn();
    render(<LoginForm onLogin={onLogin} />);
    await signIn("password");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ username: "user", password: "password" }),
      })
    );
    expect(onLogin).toHaveBeenCalledWith("user");
  });

  it("shows an error on wrong credentials", async () => {
    mockFetch(false);
    const onLogin = vi.fn();
    render(<LoginForm onLogin={onLogin} />);
    await signIn("wrong");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid username or password"
    );
    expect(onLogin).not.toHaveBeenCalled();
  });

  it.each([500, "network"])("retains credentials and allows retry after %s", async (failure) => {
    const fetchMock = vi.fn();
    if (failure === "network") fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    else fetchMock.mockResolvedValueOnce({ ok: false, status: failure });
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    const onLogin = vi.fn();
    render(<LoginForm onLogin={onLogin} />);
    await signIn("password");
    expect(await screen.findByRole("alert")).toHaveTextContent(/Could not reach the server/);
    expect(screen.getByLabelText("Username")).toHaveValue("user");
    expect(screen.getByLabelText("Password")).toHaveValue("password");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    expect(onLogin).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(onLogin).toHaveBeenCalledWith("user");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("captures credentials and guards same-tick duplicate submissions", async () => {
    const result = deferred<{ ok: boolean; status: number }>();
    const fetchMock = vi.fn(() => result.promise);
    vi.stubGlobal("fetch", fetchMock);
    const onLogin = vi.fn();
    render(<LoginForm onLogin={onLogin} />);
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "user" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password" } });
    const form = screen.getByLabelText("Username").closest("form")!;
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Username")).toBeDisabled();
    expect(screen.getByLabelText("Password")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Signing in..." })).toBeDisabled();
    await act(async () => result.resolve({ ok: true, status: 200 }));
    expect(onLogin).toHaveBeenCalledWith("user");
  });
});
