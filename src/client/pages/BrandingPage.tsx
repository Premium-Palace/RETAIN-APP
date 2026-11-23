import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { ApiError, api } from "../lib/api";
import { brandStyle } from "../lib/brand";
import type { Brand } from "../types";

type Member = {
  id: string;
  name: string;
  email: string;
  role: string;
  subscriptionStatus: string;
  access: boolean;
};

type Overview = {
  role: "manager" | "agent" | null;
  team: { id: string; name: string; slug: string } | null;
  brand: Brand;
  members: Member[] | null;
  invites: { id: string; code: string; path: string }[] | null;
  stats: { members: number; activeSeats: number; policies: number; atRisk: number; pendingIssuance: number; lapsed: number } | null;
};

export function BrandingPage() {
  const { agent, refresh } = useAuth();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [form, setForm] = useState<Brand | null>(agent?.brand ?? null);
  const [teamName, setTeamName] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [pending, setPending] = useState(false);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);

  useEffect(() => {
    api<Overview>("/api/team")
      .then((next) => {
        setOverview(next);
        setForm(next.brand);
      })
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load branding."));
  }, []);

  const preview = form ?? agent?.brand;
  if (!preview) return <p className="text-sm text-muted">Loading branding...</p>;

  async function create() {
    setPending(true);
    setError("");
    try {
      const next = await api<Overview>("/api/team", { method: "POST", body: JSON.stringify({ name: teamName }) });
      setOverview(next);
      setForm(next.brand);
      await refresh();
      setInfo("Team created. You are the manager.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not create the team.");
    } finally {
      setPending(false);
    }
  }

  async function save() {
    if (!form || !overview?.team) return;
    setPending(true);
    setError("");
    setInfo("");
    try {
      const next = await api<Overview>("/api/team/brand", {
        method: "PATCH",
        body: JSON.stringify({ ...form, teamId: overview.team.id, poweredBy: form.poweredBy }),
      });
      setOverview(next);
      setForm(next.brand);
      await refresh();
      setInfo("Branding saved.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save branding.");
    } finally {
      setPending(false);
    }
  }

  async function upload(file: File) {
    if (!overview?.team) return;
    setError("");
    const mime = file.type === "image/jpg" ? "image/jpeg" : file.type;
    if (!["image/png", "image/jpeg", "image/webp"].includes(mime)) {
      setError("Use a PNG, JPG, or WebP logo.");
      return;
    }
    if (file.size > 512 * 1024) {
      setError("Logo must be 512KB or smaller.");
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    setLogoPreview(URL.createObjectURL(file));
    setPending(true);
    try {
      const next = await api<Overview>("/api/team/logo", {
        method: "POST",
        body: JSON.stringify({ mime, base64: btoa(binary), teamId: overview.team.id }),
      });
      setOverview(next);
      setForm(next.brand);
      await refresh();
      setInfo("Logo saved.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save the logo.");
    } finally {
      setPending(false);
    }
  }

  async function invite() {
    setPending(true);
    setError("");
    try {
      await api("/api/team/invites", { method: "POST" });
      setOverview(await api<Overview>("/api/team"));
      setInfo("Invite code created. Share the link. It does not send email.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not create an invite.");
    } finally {
      setPending(false);
    }
  }

  async function remove(memberId: string) {
    setPending(true);
    setError("");
    try {
      setOverview(await api<Overview>(`/api/team/members/${memberId}`, { method: "DELETE" }));
      setInfo("Removed from the team. Their book stays private.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not remove that person.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <header>
          <h1 className="font-display text-4xl">Branding</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Managers can brand this desk for their team. Each person still pays $20 a month for their own seat. Agents only see their own clients.
          </p>
        </header>
        {error ? <Notice>{error}</Notice> : null}
        {info ? <Notice tone="ok">{info}</Notice> : null}
        {!overview?.team ? (
          <form
            className="space-y-3 rounded-2xl border border-line bg-card p-5"
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <h2 className="font-display text-2xl">Create a team</h2>
            <Label htmlFor="team-name">Team name</Label>
            <Input id="team-name" value={teamName} onChange={(event) => setTeamName(event.target.value)} required />
            <Button type="submit" disabled={pending}>Create team</Button>
          </form>
        ) : overview.role !== "manager" ? (
          <p className="text-sm text-muted">Only a manager can change branding for {overview.brand.agencyLabel}.</p>
        ) : form ? (
          <form
            className="space-y-4 rounded-2xl border border-line bg-card p-5"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <Field id="app-name" label="App name">
              <Input id="app-name" value={form.appName} onChange={(event) => setForm({ ...form, appName: event.target.value })} required />
            </Field>
            <Field id="agency-label" label="Agency name">
              <Input id="agency-label" value={form.agencyLabel} onChange={(event) => setForm({ ...form, agencyLabel: event.target.value })} required />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <ColorField id="primary" label="Primary color" value={form.primaryColor} onChange={(primaryColor) => setForm({ ...form, primaryColor })} />
              <ColorField id="accent" label="Accent color" value={form.accentColor} onChange={(accentColor) => setForm({ ...form, accentColor })} />
            </div>
            <Field id="slug" label="Sign-in link">
              <Input id="slug" value={form.slug ?? ""} onChange={(event) => setForm({ ...form, slug: event.target.value })} />
            </Field>
            <p className="text-xs text-muted">Agents open /t/{form.slug || "your-link"}</p>
            <Field id="support-email" label="Support email">
              <Input id="support-email" value={form.supportEmail} onChange={(event) => setForm({ ...form, supportEmail: event.target.value })} />
            </Field>
            <Field id="support-phone" label="Support phone">
              <Input id="support-phone" value={form.supportPhone} onChange={(event) => setForm({ ...form, supportPhone: event.target.value })} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.poweredBy} onChange={(event) => setForm({ ...form, poweredBy: event.target.checked })} />
              Show Powered by Retain
            </label>
            <Field id="logo" label="Logo">
              <input
                id="logo"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void upload(file);
                }}
              />
            </Field>
            <p className="text-xs text-muted">PNG, JPG, or WebP. 512KB maximum.</p>
            <Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save branding"}</Button>
          </form>
        ) : null}
        {overview?.role === "manager" && overview.stats ? (
          <section className="rounded-2xl border border-line bg-card p-5">
            <h2 className="font-display text-2xl">Team totals</h2>
            <p className="mt-1 text-sm text-muted">Counts only. Client names stay in each agent's own book.</p>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <Stat label="People" value={overview.stats.members} />
              <Stat label="Active seats" value={overview.stats.activeSeats} />
              <Stat label="Policies" value={overview.stats.policies} />
              <Stat label="At risk" value={overview.stats.atRisk} />
              <Stat label="Pending" value={overview.stats.pendingIssuance} />
              <Stat label="Lapsed" value={overview.stats.lapsed} />
            </dl>
          </section>
        ) : null}
        {overview?.role === "manager" ? (
          <section className="space-y-3 rounded-2xl border border-line bg-card p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-2xl">People</h2>
              <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void invite()}>
                Create invite code
              </Button>
            </div>
            <p className="text-sm text-muted">Each person needs their own $20 subscription. An invite code does not email anyone.</p>
            {overview.invites?.map((invite) => (
              <p key={invite.id} className="rounded-lg bg-paper px-3 py-2 text-sm">
                Code {invite.code}. Link {invite.path}
              </p>
            ))}
            <ul className="divide-y divide-line">
              {overview.members?.map((member) => (
                <li key={member.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span>
                    <span className="block font-medium">{member.name}</span>
                    <span className="text-muted">{member.email} · {member.role} · {member.access ? "active seat" : member.subscriptionStatus}</span>
                  </span>
                  {member.id !== agent?.id ? (
                    <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void remove(member.id)}>
                      Remove
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
      <BrandPreview brand={{ ...preview, logoUrl: logoPreview || preview.logoUrl }} />
    </div>
  );
}

function BrandPreview({ brand }: { brand: Brand }) {
  return (
    <aside className="h-fit overflow-hidden rounded-2xl border border-line shadow-sm" style={brandStyle(brand)}>
      <div className="p-5 text-[#f5f5f5]" style={{ background: brand.primaryColor }}>
        <p className="text-xs uppercase tracking-[0.2em] text-[#f5f5f5]/60">{brand.agencyLabel}</p>
        <p className="mt-2 flex items-center gap-2 font-display text-3xl">
          {brand.logoUrl ? <img src={brand.logoUrl} alt="" className="h-10 w-10 rounded-full bg-paper object-cover" /> : null}
          {brand.appName}
        </p>
        <p className="mt-3 text-sm text-[#f5f5f5]/75">Keep the policies you already wrote.</p>
        {brand.poweredBy ? <p className="mt-6 text-xs text-[#f5f5f5]/50">Powered by Retain</p> : null}
      </div>
      <div className="space-y-3 bg-card p-5">
        <p className="text-xs uppercase tracking-wide text-muted">Live preview</p>
        <button type="button" className="rounded-lg px-4 py-2 text-sm text-[#0a0a0a]" style={{ background: brand.accentColor }}>
          Accent button
        </button>
        {brand.supportEmail || brand.supportPhone ? (
          <p className="text-xs text-muted">{[brand.supportEmail, brand.supportPhone].filter(Boolean).join(" · ")}</p>
        ) : null}
      </div>
    </aside>
  );
}

function ColorField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  const picker = /^#[0-9a-f]{6}$/i.test(value) ? value : "#17202b";
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <input id={`${id}-picker`} aria-label={`${label} picker`} type="color" value={picker} onChange={(event) => onChange(event.target.value)} className="h-10 w-12 rounded border border-line bg-card" />
        <Input id={id} value={value} onChange={(event) => onChange(event.target.value)} />
      </div>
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

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-paper px-3 py-2">
      <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
      <dd className="font-display text-2xl">{value}</dd>
    </div>
  );
}
