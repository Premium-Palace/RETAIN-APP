import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Notice } from "../../components/Shell";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { ApiError, api } from "../../lib/api";

type Settings = {
  default_theme: string;
  plan_display: string;
  invite_role: string;
  invite_comp: string;
  approved_unpaid_days: string;
  feature_assistant: string;
  feature_documents: string;
  feature_carrier_import: string;
};

export function AdminConfigPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [billingMode, setBillingMode] = useState("preview");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    void api<{ settings: Settings; billingMode: string }>("/api/admin/configuration")
      .then((result) => {
        setSettings(result.settings);
        setBillingMode(result.billingMode);
      })
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load configuration."));
  }, []);

  async function save() {
    if (!settings) return;
    setError("");
    const result = await api<{ settings: Settings }>("/api/admin/configuration", { method: "PUT", body: JSON.stringify({ settings }) });
    setSettings(result.settings);
    setInfo("Configuration saved.");
  }

  if (!settings) return error ? <Notice>{error}</Notice> : <p className="text-sm text-muted">Loading configuration...</p>;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs uppercase tracking-[0.18em] text-muted">Owner</p>
        <h1 className="mt-2 font-display text-4xl">Configuration</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">Platform settings in one place. Team branding, carriers, and licensing stay on their existing pages.</p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {info ? <Notice tone="ok">{info}</Notice> : null}
      <section className="grid gap-3 rounded-2xl border border-line bg-card p-4">
        <h2 className="font-display text-2xl">Branding and theme</h2>
        <p className="text-sm text-muted">Agency colors and the logo are edited on the branding page.</p>
        <Link className="text-sm text-teal underline" to="/branding">Open branding</Link>
        <label className="grid gap-1 text-sm">Default theme
          <select aria-label="Default theme" className="h-10 rounded-lg border border-line bg-card px-3" value={settings.default_theme} onChange={(event) => setSettings({ ...settings, default_theme: event.target.value })}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="ocean">Ocean</option>
          </select>
        </label>
      </section>
      <section className="grid gap-3 rounded-2xl border border-line bg-card p-4">
        <h2 className="font-display text-2xl">Billing</h2>
        <p className="text-sm">Mode: {billingMode}. Card numbers are never stored here.</p>
        <label className="grid gap-1 text-sm">Plan display
          <Input aria-label="Plan display" value={settings.plan_display} onChange={(event) => setSettings({ ...settings, plan_display: event.target.value })} />
        </label>
      </section>
      <section className="grid gap-3 rounded-2xl border border-line bg-card p-4">
        <h2 className="font-display text-2xl">Invite defaults</h2>
        <label className="grid gap-1 text-sm">Role
          <select aria-label="Invite role" className="h-10 rounded-lg border border-line bg-card px-3" value={settings.invite_role} onChange={(event) => setSettings({ ...settings, invite_role: event.target.value })}>
            <option value="agent">Agent</option>
            <option value="manager">Manager</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">Comp
          <select aria-label="Invite comp" className="h-10 rounded-lg border border-line bg-card px-3" value={settings.invite_comp} onChange={(event) => setSettings({ ...settings, invite_comp: event.target.value })}>
            <option value="none">None</option>
            <option value="forever">Complimentary</option>
          </select>
        </label>
      </section>
      <section className="grid gap-3 rounded-2xl border border-line bg-card p-4">
        <h2 className="font-display text-2xl">Tables, statuses, and attention</h2>
        <p className="text-sm text-muted">Pipeline statuses: Underwriting, Approved, Issue Paid, Cancelled.</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="text-teal underline" to="/carriers">Carrier table</Link>
          <Link className="text-teal underline" to="/licensing">Licensing table</Link>
        </div>
        <label className="grid gap-1 text-sm">Approved and unpaid for this many days
          <Input aria-label="Approved unpaid days" value={settings.approved_unpaid_days} onChange={(event) => setSettings({ ...settings, approved_unpaid_days: event.target.value })} />
        </label>
      </section>
      <section className="grid gap-2 rounded-2xl border border-line bg-card p-4">
        <h2 className="font-display text-2xl">Feature toggles</h2>
        {([
          ["feature_assistant", "Assistant"],
          ["feature_documents", "Documents"],
          ["feature_carrier_import", "Carrier import"],
        ] as const).map(([key, label]) => (
          <label key={key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings[key] === "true"} onChange={(event) => setSettings({ ...settings, [key]: event.target.checked ? "true" : "false" })} />
            {label}
          </label>
        ))}
      </section>
      <Button type="button" onClick={() => void save().catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not save."))}>Save configuration</Button>
    </div>
  );
}
