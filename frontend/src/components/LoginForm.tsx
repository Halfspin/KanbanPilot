import { useRef, useState, type SubmitEvent } from "react";
import { login } from "@/lib/api";

type LoginFormProps = {
  onLogin: (username: string) => void;
  notice?: string;
};

export const LoginForm = ({ onLogin, notice }: LoginFormProps) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError("");
    const submittedUsername = username;
    const submittedPassword = password;
    try {
      if (await login(submittedUsername, submittedPassword)) {
        onLogin(submittedUsername);
      } else {
        setError("Invalid username or password");
      }
    } catch {
      setError("Could not reach the server. Please try signing in again.");
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 rounded-[32px] border border-[var(--stroke)] bg-white/80 p-8 shadow-[var(--shadow)]"
      >
        <div className="h-2 w-10 rounded-full bg-[var(--accent-yellow)]" />
        <h1 className="font-display text-3xl font-semibold text-[var(--navy-dark)]">
          Kanban Pilot
        </h1>
        <p className="text-sm text-[var(--gray-text)]">Sign in to see your board.</p>
        {notice && <p role="status" className="text-sm text-[var(--secondary-purple)]">{notice}</p>}
        <input
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          aria-label="Username"
          placeholder="Username"
          autoComplete="username"
          disabled={pending}
          className="w-full rounded-xl border border-[var(--stroke)] bg-white px-3 py-2 text-sm text-[var(--navy-dark)] outline-none transition focus:border-[var(--primary-blue)]"
          required
        />
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-label="Password"
          placeholder="Password"
          autoComplete="current-password"
          disabled={pending}
          className="w-full rounded-xl border border-[var(--stroke)] bg-white px-3 py-2 text-sm text-[var(--navy-dark)] outline-none transition focus:border-[var(--primary-blue)]"
          required
        />
        {error && (
          <p role="alert" className="text-sm font-semibold text-[var(--secondary-purple)]">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="w-full rounded-full bg-[var(--secondary-purple)] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white transition hover:brightness-110"
        >
          {pending ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </main>
  );
};
