import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useAuth } from "../../auth";
import { Notice } from "../../components/Shell";
import { Button } from "../../components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { ApiError, api } from "../../lib/api";

type Invite = {
  id: string;
  label: string;
  role: string;
  comp: string;
  compUntil: string | null;
  uses: number;
  maxUses: number | null;
  expiresAt: string | null;
  createdAt: string;
  status: string;
  url: string;
};

type Joiner = { id: string; name: string; email: string; joinedAt: string };
type Upline = { id: string; name: string; email: string; teamName: string };

export function AdminInvitesPage() {
  const { agent } = useAuth();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [uplines, setUplines] = useState<Upline[]>([]);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({ label: "", role: "agent", uplineAgentId: "", comp: "none", compUntil: "", maxUses: "", expiresAt: "" });
  const [openId, setOpenId] = useState<string | null>(null);
  const [joiners, setJoiners] = useState<Joiner[]>([]);
  const [qr, setQr] = useState<string | null>(null);

  async function load() {
    const result = await api<{ invites: Invite[]; uplines: Upline[] }>("/api/admin/invites");
    setInvites(result.invites);
    setUplines(result.uplines);
    if (!form.uplineAgentId && agent) setForm((current) => ({ ...current, uplineAgentId: current.uplineAgentId || agent.id }));
  }

  useEffect(() => {
    if (!agent?.platformOwner) return;
    void load().catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load invites."));
  }, [agent?.platformOwner]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await api("/api/admin/invites", {
        method: "POST",
        body: JSON.stringify({
          label: form.label,
          role: form.role,
          uplineAgentId: form.uplineAgentId || agent?.id,
          comp: form.comp,
          compUntil: form.comp === "until" ? form.compUntil : null,
          maxUses: form.maxUses ? Number(form.maxUses) : null,
          expiresAt: form.expiresAt || null,
        }),
      });
      setForm({ label: "", role: "agent", uplineAgentId: form.uplineAgentId, comp: "none", compUntil: "", maxUses: "", expiresAt: "" });
      setInfo("Invite link created.");
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not create the invite.");
    } finally {
      setPending(false);
    }
  }

  async function copy(url: string) {
    await navigator.clipboard.writeText(url);
    setInfo("Link copied.");
  }

  async function showQr(url: string) {
    setQr(await QRCode.toDataURL(url, { margin: 1, width: 280 }));
  }

  async function open(id: string) {
    const result = await api<Invite & { joiners: Joiner[] }>(`/api/admin/invites/${id}`);
    setOpenId(id);
    setJoiners(result.joiners);
  }

  async function revoke(id: string) {
    await api(`/api/admin/invites/${id}/revoke`, { method: "POST" });
    setInfo("Invite revoked.");
    await load();
  }

  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs uppercase tracking-[0.16em] text-muted">Owner</p>
        <h1 className="font-display text-4xl">Invites</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          People who sign up through a link join your downline. A manager gets their own team under you. Complimentary access can be none, forever, or until a date.
        </p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {info ? <Notice tone="ok">{info}</Notice> : null}
      <form className="grid gap-3 rounded-2xl border border-line bg-card p-4 sm:grid-cols-2" onSubmit={(event) => void create(event)}>
        <label className="grid gap-1 text-sm">Label
          <Input aria-label="Invite label" placeholder="Managers demo" value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} required />
        </label>
        <label className="grid gap-1 text-sm">Role on join
          <select aria-label="Role on join" className="h-10 rounded-lg border border-line bg-card px-3" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
            <option value="agent">Agent</option>
            <option value="manager">Manager</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">Upline
          <select aria-label="Upline" className="h-10 rounded-lg border border-line bg-card px-3" value={form.uplineAgentId} onChange={(event) => setForm({ ...form, uplineAgentId: event.target.value })}>
            {uplines.map((person) => (
              <option key={person.id} value={person.id}>{person.name} · {person.teamName}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">Complimentary access
          <select aria-label="Complimentary access" className="h-10 rounded-lg border border-line bg-card px-3" value={form.comp} onChange={(event) => setForm({ ...form, comp: event.target.value })}>
            <option value="none">None</option>
            <option value="forever">Forever</option>
            <option value="until">Until a date</option>
          </select>
        </label>
        {form.comp === "until" ? (
          <label className="grid gap-1 text-sm">Comp until
            <Input aria-label="Comp until" type="date" value={form.compUntil} onChange={(event) => setForm({ ...form, compUntil: event.target.value })} required />
          </label>
        ) : null}
        <label className="grid gap-1 text-sm">Max uses
          <Input aria-label="Max uses" inputMode="numeric" placeholder="Optional" value={form.maxUses} onChange={(event) => setForm({ ...form, maxUses: event.target.value })} />
        </label>
        <label className="grid gap-1 text-sm">Link expires
          <Input aria-label="Link expires" type="date" value={form.expiresAt} onChange={(event) => setForm({ ...form, expiresAt: event.target.value })} />
        </label>
        <div className="flex items-end">
          <Button type="submit" disabled={pending}>{pending ? "Creating..." : "Create invite link"}</Button>
        </div>
      </form>
      <div className="space-y-3">
        {invites.map((invite) => (
          <article key={invite.id} className="rounded-2xl border border-line bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl">{invite.label}</h2>
                <p className="text-sm text-muted">
                  {invite.role} · comp {invite.comp}{invite.compUntil ? ` until ${invite.compUntil.slice(0, 10)}` : ""} · {invite.uses}/{invite.maxUses ?? "unlimited"} uses · expires {invite.expiresAt ? invite.expiresAt.slice(0, 10) : "never"} · created {invite.createdAt.slice(0, 10)}
                </p>
              </div>
              <span className="rounded-full bg-paper px-2 py-1 text-xs uppercase tracking-wide">{invite.status}</span>
            </div>
            <p className="mt-2 break-all text-sm">{invite.url}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void copy(invite.url)}>Copy link</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void showQr(invite.url)}>QR code</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void open(invite.id).catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load joiners."))}>Who joined</Button>
              {invite.status === "active" ? <Button type="button" size="sm" variant="outline" onClick={() => void revoke(invite.id).catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not revoke."))}>Revoke</Button> : null}
            </div>
            {openId === invite.id ? (
              <ul className="mt-3 border-t border-line pt-3 text-sm">
                {joiners.length === 0 ? <li className="text-muted">Nobody has joined through this link yet.</li> : joiners.map((joiner) => (
                  <li key={joiner.id}>{joiner.name} · {joiner.email} · {joiner.joinedAt.slice(0, 10)}</li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}
      </div>
      <Dialog open={Boolean(qr)} onOpenChange={(open) => { if (!open) setQr(null); }}>
        <DialogContent>
          <DialogTitle>Invite QR code</DialogTitle>
          {qr ? <img src={qr} alt="Invite QR code" className="mx-auto mt-4 h-64 w-64" /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
