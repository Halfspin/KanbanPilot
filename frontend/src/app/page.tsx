"use client";

import { useCallback, useEffect, useState } from "react";
import { KanbanBoard } from "@/components/KanbanBoard";
import { LoginForm } from "@/components/LoginForm";
import { getMe, logout } from "@/lib/api";

export default function Home() {
  // undefined while checking the session, null when signed out.
  const [username, setUsername] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [sessionNotice, setSessionNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    getMe().then((name) => {
      if (!cancelled) setUsername(name);
    }).catch(() => {
      if (!cancelled) setError("Could not check your session. Reload to try again.");
    });
    return () => { cancelled = true; };
  }, []);

  const handleLogout = useCallback(async () => {
    await logout();
    setSessionNotice("");
    setUsername(null);
  }, []);

  const handleSessionExpired = useCallback(() => {
    setSessionNotice("Your session expired. Unsaved changes were not confirmed saved. Sign in again.");
    setUsername(null);
  }, []);

  if (username === undefined) {
    return <main className="flex min-h-screen items-center justify-center"><p role="status">{error || "Checking session..."}</p></main>;
  }
  if (username === null) {
    return <LoginForm onLogin={(name) => { setSessionNotice(""); setUsername(name); }} notice={sessionNotice} />;
  }
  return <KanbanBoard onLogout={handleLogout} onSessionExpired={handleSessionExpired} />;
}
