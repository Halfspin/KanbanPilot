import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LoginForm } from "@/components/LoginForm";

const mockFetch = (ok: boolean) => {
  const fetchMock = vi.fn().mockResolvedValue({ ok });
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
});
