import { useState, type FormEvent, type ReactNode } from "react";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { ApiError, api } from "../lib/api";
import type { Agent } from "../types";

export function AccountPage() {
  const { agent, config, setAgent } = useAuth();
  const [name, setName] = useState(agent?.name ?? "");
  const [email, setEmail] = useState(agent?.email ?? "");
  const [phone, setPhone] = useState(agent?.phone ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [billing, setBilling] = useState("");

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setError("");
    setInfo("");
    try {
      const result = await api<{ agent: Agent }>("/api/account", { method: "PATCH", body: JSON.stringify({ name, email, phone }) });
      setAgent(result.agent);
      setInfo(result.agent.email !== agent?.email ? "Saved. The new email is flagged until it is confirmed." : "Saved.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save your account.");
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    setError("");
    setInfo("");
    try {
      await api("/api/account/password", { method: "POST", body: JSON.stringify({ currentPassword, nextPassword }) });
      setCurrentPassword("");
      setNextPassword("");
      setInfo("Password updated.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not change the password.");
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <header>
        <h1 className="font-display text-4xl">My Account</h1>
        <p className="mt-2 text-sm text-muted">Your name, email, phone, password, and billing. Card numbers are never stored in Retain.</p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {info ? <Notice tone="ok">{info}</Notice> : null}
      <form className="space-y-4 rounded-2xl border border-line bg-card p-5" onSubmit={(event) => void saveProfile(event)}>
        <Field id="account-name" label="Name"><Input id="account-name" value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field id="account-email" label="Email"><Input id="account-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
        <Field id="account-phone" label="Phone"><Input id="account-phone" value={phone} onChange={(event) => setPhone(event.target.value)} /></Field>
        <Button type="submit">Save profile</Button>
      </form>
      <form className="space-y-4 rounded-2xl border border-line bg-card p-5" onSubmit={(event) => void savePassword(event)}>
        <h2 className="font-display text-2xl">Password</h2>
        <Field id="current-password" label="Current password"><Input id="current-password" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></Field>
        <Field id="next-password" label="New password"><Input id="next-password" type="password" value={nextPassword} onChange={(event) => setNextPassword(event.target.value)} /></Field>
        <Button type="submit">Change password</Button>
      </form>
      <section className="rounded-2xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Billing</h2>
        <p className="mt-2 text-sm text-muted">{config?.billingMode === "preview" ? "Preview mode. No card is on file." : "Manage the card in Stripe."} Plan {config?.priceLabel ?? "$20/month"}.</p>
        <Button type="button" className="mt-3" variant="outline" onClick={() => void api<{ message: string }>("/api/account/billing-portal", { method: "POST" }).then((result) => setBilling(result.message))}>Stripe Customer Portal</Button>
        {billing ? <p className="mt-3 text-sm text-muted">{billing}</p> : null}
      </section>
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
