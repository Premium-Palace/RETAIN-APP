import { useState } from "react";
import { useParams } from "react-router";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";

export function ResetPasswordPage() {
  const { token = "" } = useParams();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api("/api/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) });
      setDone(true);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not reset the password.");
    }
  }

  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <h1 className="font-display text-4xl">Choose a new password</h1>
      {done ? <p className="mt-4 text-sm">Password saved. You can sign in with it now.</p> : (
        <form className="mt-6 grid gap-3" onSubmit={(event) => void submit(event)}>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Input aria-label="New password" type="password" minLength={10} value={password} onChange={(event) => setPassword(event.target.value)} required />
          <Button type="submit">Save password</Button>
        </form>
      )}
    </main>
  );
}
