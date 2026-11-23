import { useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { ApiError, api } from "../lib/api";
import type { Agent } from "../types";

export function SettingsPage() {
  const { agent, config, setAgent } = useAuth();
  const [name, setName] = useState(agent?.name ?? "");
  const [phone, setPhone] = useState(agent?.phone ?? "");
  const [agencyName, setAgencyName] = useState(agent?.agencyName ?? "");
  const [sid, setSid] = useState("");
  const [token, setToken] = useState("");
  const [from, setFrom] = useState(agent?.twilioFromNumber ?? "");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [pending, setPending] = useState(false);

  async function save(extra: Record<string, unknown> = {}) {
    setPending(true);
    setError("");
    setInfo("");
    try {
      const twilio = Boolean(sid || token || extra.clearTwilio);
      const result = await api<{ agent: Agent }>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          name,
          phone,
          agencyName,
          ...(twilio ? { twilioAccountSid: sid, twilioAuthToken: token, twilioFromNumber: from, ...extra } : extra),
        }),
      });
      setAgent(result.agent);
      setToken("");
      setInfo("Saved.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save settings.");
    } finally {
      setPending(false);
    }
  }

  const source =
    agent?.twilioSource === "agent"
      ? "Texts send from your Twilio number."
      : agent?.twilioSource === "platform"
        ? "Texts send from the platform number."
        : "Sending is off until a Twilio number is connected.";

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <header>
        <h1 className="font-display text-4xl">Settings</h1>
        <p className="mt-2 text-sm text-muted">{source}</p>
      </header>
      {agent?.teamRole === "manager" ? (
        <p className="text-sm">
          <Link to="/branding" className="font-medium text-teal-dark underline">Edit team branding</Link>
        </p>
      ) : agent?.teamRole === "agent" ? (
        <p className="text-sm text-muted">You are on {agent.brand.agencyLabel}. A manager sets the branding. Your book stays private.</p>
      ) : null}
      {error ? <Notice>{error}</Notice> : null}
      {info ? <Notice tone="ok">{info}</Notice> : null}
      <form
        className="space-y-4 rounded-2xl border border-line bg-card p-5"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 className="font-display text-2xl">Profile</h2>
        <Field id="name" label="Name">
          <Input id="name" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field id="agency" label="Agency">
          <Input id="agency" value={agencyName} onChange={(event) => setAgencyName(event.target.value)} />
        </Field>
        <Field id="phone" label="Callback number">
          <Input id="phone" value={phone} onChange={(event) => setPhone(event.target.value)} />
        </Field>
        <p className="text-xs text-muted">Follow-up templates fill this number in for clients.</p>
        <h2 className="pt-2 font-display text-2xl">Your Twilio number</h2>
        <p className="text-sm text-muted">
          Connect your own account if texts should come from you. Leave this blank to use the platform number
          {config?.platformTwilio ? ", which is configured." : ". A platform number is not configured in this environment."} Auth tokens are encrypted on the server and never shown again.
        </p>
        <Field id="sid" label="Account SID">
          <Input id="sid" value={sid} onChange={(event) => setSid(event.target.value)} placeholder={agent?.twilioConnected ? "Saved" : "ACxxxxxxxx"} />
        </Field>
        <Field id="token" label="Auth token">
          <Input id="token" type="password" value={token} onChange={(event) => setToken(event.target.value)} placeholder={agent?.twilioConnected ? "Saved. Enter only to replace." : ""} />
        </Field>
        <Field id="from" label="From number">
          <Input id="from" value={from} onChange={(event) => setFrom(event.target.value)} placeholder="+15550100140" />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving..." : "Save settings"}
          </Button>
          {agent?.twilioConnected ? (
            <Button type="button" variant="outline" disabled={pending} onClick={() => void save({ clearTwilio: true })}>
              Remove my Twilio number
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
