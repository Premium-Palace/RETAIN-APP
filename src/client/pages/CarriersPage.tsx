import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { Link } from "react-router";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";

type Carrier = {
  id: string;
  name: string;
  writingNumber: string;
  appointmentStatus: string;
  portalUrl: string;
  notes: string;
  lastImportAt: string | null;
  policies: number;
  active: number;
  atRisk: number;
  pending: number;
  stale: boolean;
  verify: string;
};

const empty = { name: "", writingNumber: "", appointmentStatus: "Appointed", portalUrl: "", notes: "" };

export function CarriersPage() {
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [draft, setDraft] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  async function load() {
    const result = await api<{ carriers: Carrier[] }>("/api/carriers");
    setCarriers(result.carriers);
  }

  useEffect(() => {
    void load().catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load carriers."));
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (editing) await api(`/api/carriers/${editing}`, { method: "PATCH", body: JSON.stringify(draft) });
    else await api("/api/carriers", { method: "POST", body: JSON.stringify(draft) });
    setDraft(empty);
    setEditing(null);
    setInfo(editing ? "Carrier updated." : "Carrier added.");
    await load();
  }

  async function remove(id: string) {
    await api(`/api/carriers/${id}`, { method: "DELETE" });
    await load();
  }

  const stale = carriers.filter((carrier) => carrier.stale);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">My carriers</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Carriers you are appointed with. Counts come from your book only. Portal addresses are marked verify. Agent-services lines, not policyholder customer service. Phone numbers stay blank until you add a verified one.
        </p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {info ? <Notice tone="ok">{info}</Notice> : null}
      {stale.length ? (
        <Notice>
          Upload fresh carrier reports. {stale.map((carrier) => carrier.name).join(", ")} {stale.length === 1 ? "has" : "have"} not been imported in over 7 days.
        </Notice>
      ) : null}
      <form className="grid gap-3 rounded-2xl border border-line bg-card p-4 sm:grid-cols-2" onSubmit={(event) => void save(event).catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not save that carrier."))}>
        <Field label="Carrier name"><Input aria-label="Carrier name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
        <Field label="Writing number"><Input aria-label="Writing number" value={draft.writingNumber} onChange={(event) => setDraft({ ...draft, writingNumber: event.target.value })} /></Field>
        <Field label="Appointment status">
          <select aria-label="Appointment status" className="h-10 rounded-lg border border-line bg-card px-3" value={draft.appointmentStatus} onChange={(event) => setDraft({ ...draft, appointmentStatus: event.target.value })}>
            <option>Appointed</option>
            <option>Pending</option>
            <option>Terminated</option>
          </select>
        </Field>
        <Field label="Portal URL"><Input aria-label="Portal URL" placeholder="https://" value={draft.portalUrl} onChange={(event) => setDraft({ ...draft, portalUrl: event.target.value })} /></Field>
        <Field label="Notes"><Input aria-label="Carrier notes" value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></Field>
        <div className="flex items-end gap-2">
          <Button type="submit">{editing ? "Save carrier" : "Add carrier"}</Button>
          {editing ? <Button type="button" variant="outline" onClick={() => { setEditing(null); setDraft(empty); }}>Cancel</Button> : null}
        </div>
      </form>
      <div className="grid gap-4 lg:grid-cols-2">
        {carriers.map((carrier) => (
          <article key={carrier.id} className="space-y-3 rounded-2xl border border-line bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl">{carrier.name}</h2>
                <p className="text-sm text-muted">{carrier.appointmentStatus}{carrier.writingNumber ? ` · Writing # ${carrier.writingNumber}` : ""}</p>
              </div>
              {carrier.stale ? <span className="rounded-full bg-copper/15 px-2 py-1 text-xs text-copper">No import in over 7 days</span> : <span className="rounded-full bg-teal/10 px-2 py-1 text-xs text-teal-dark">Report is current</span>}
            </div>
            <p className="text-sm">{carrier.policies} policies · {carrier.active} active · {carrier.atRisk} at risk · {carrier.pending} pending</p>
            <p className="text-sm text-muted">Last import: {carrier.lastImportAt ? carrier.lastImportAt.slice(0, 10) : "Never"}</p>
            {carrier.notes && carrier.notes !== "Verify this portal address before you use it." ? <p className="text-sm">{carrier.notes}</p> : null}
            {carrier.verify ? <p className="text-xs text-muted">{carrier.verify}</p> : null}
            <div className="flex flex-wrap gap-2">
              {carrier.portalUrl ? <a className="inline-flex h-9 items-center rounded-lg bg-teal px-3 text-sm text-[color:var(--color-on-accent,#0a0a0a)]" href={carrier.portalUrl} target="_blank" rel="noreferrer">Open portal</a> : null}
              <Link className="inline-flex h-9 items-center rounded-lg border border-line px-3 text-sm" to={`/import?carrier=${carrier.id}`}>Import report</Link>
              <Button type="button" variant="outline" size="sm" onClick={() => { setEditing(carrier.id); setDraft({ name: carrier.name, writingNumber: carrier.writingNumber, appointmentStatus: carrier.appointmentStatus, portalUrl: carrier.portalUrl, notes: carrier.notes }); }}>Edit</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => void remove(carrier.id).catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not remove that carrier."))}>Remove</Button>
            </div>
          </article>
        ))}
      </div>
      <Directory />
    </div>
  );
}

type DirectoryRow = { id: string; name: string; phones: string; hours: string; emails: string; lines: string; last_verified: string | null; verify_note: string };

function Directory() {
  const { agent } = useAuth();
  const canEdit = Boolean(agent?.platformOwner || agent?.teamRole === "manager");
  const [rows, setRows] = useState<DirectoryRow[]>([]);
  const [editing, setEditing] = useState<DirectoryRow | null>(null);
  async function load() {
    const result = await api<{ rows: DirectoryRow[] }>("/api/directory");
    setRows(result.rows);
  }
  useEffect(() => { void load(); }, []);
  return (
    <section className="space-y-3">
      <h2 className="font-display text-3xl">Carrier directory</h2>
      <p className="text-sm text-muted">Agent-services lines, not policyholder customer service. Please verify before you call. Last verified is the date this row was saved.</p>
      <div className="overflow-x-auto rounded-2xl border border-line">
        <table className="min-w-[800px] w-full text-left text-sm">
          <thead className="text-xs uppercase text-muted"><tr>{["Carrier", "Phone", "Hours", "Email", ""].map((label) => <th key={label} className="px-2 py-2">{label}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-line align-top">
                <td className="px-2 py-2">{row.name}{row.lines ? <div className="text-xs text-muted">{row.lines}</div> : null}<div className="text-xs text-copper">{row.verify_note}{row.last_verified ? ` · last verified ${row.last_verified}` : ""}</div></td>
                <td className="px-2 py-2">{contactLinks(row.phones, "tel")}</td>
                <td className="px-2 py-2">{row.hours || "verify"}</td>
                <td className="px-2 py-2">{contactLinks(row.emails, "mailto")}</td>
                <td>{canEdit ? <button type="button" className="text-teal" onClick={() => setEditing(row)}>Edit</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing ? (
        <form className="grid gap-2 rounded-2xl border border-line bg-card p-4" onSubmit={(event) => {
          event.preventDefault();
          void api(`/api/directory/${editing.id}`, { method: "PATCH", body: JSON.stringify({ phones: editing.phones, hours: editing.hours, emails: editing.emails, lines: editing.lines, verifyNote: editing.verify_note }) }).then(() => { setEditing(null); return load(); });
        }}>
          <p className="font-medium">Edit {editing.name}</p>
          <Input aria-label="Phones" value={editing.phones} onChange={(event) => setEditing({ ...editing, phones: event.target.value })} />
          <Input aria-label="Hours" value={editing.hours} onChange={(event) => setEditing({ ...editing, hours: event.target.value })} />
          <Input aria-label="Emails" value={editing.emails} onChange={(event) => setEditing({ ...editing, emails: event.target.value })} />
          <Input aria-label="Lines" value={editing.lines} onChange={(event) => setEditing({ ...editing, lines: event.target.value })} />
          <Button type="submit">Save directory row</Button>
        </form>
      ) : null}
    </section>
  );
}

function contactLinks(value: string, kind: "tel" | "mailto") {
  if (!value.trim()) return <span className="text-muted">verify</span>;
  return value.split(";").map((part) => {
    const label = part.trim();
    const target = kind === "tel" ? label.replace(/[^\d+]/g, "") : label.replace(/^.*:\s*/, "");
    return <a key={label} className="mr-2 block text-teal" href={`${kind}:${target}`}>{label}</a>;
  });
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid gap-1 text-sm"><span className="font-medium">{label}</span>{children}</label>;
}
