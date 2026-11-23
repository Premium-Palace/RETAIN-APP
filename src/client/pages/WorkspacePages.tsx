import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";
import { formatMoney } from "../../domain/values";

type Task = { id: string; title: string; client_name: string; due_date: string | null; done_at: string | null; kind: string };
type Contact = { id: string; name: string; phone: string; email: string; state: string; stage: string };
type Rank = { id: string; name: string; premium: number; policies: number; rank: number; you: boolean };

export function CrmPage() {
  const [tab, setTab] = useState("tasks");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [name, setName] = useState("");
  const [task, setTask] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const result = await api<{ tasks: Task[]; contacts: Contact[] }>("/api/crm");
    setTasks(result.tasks);
    setContacts(result.contacts);
  }
  useEffect(() => { void load().catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load CRM.")); }, []);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-4xl">My CRM</h1>
        <Button type="button" onClick={() => setTab("pipeline")}>+ New contact</Button>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      <div className="flex gap-2">
        {[["tasks", "Tasks & Calendar"], ["pipeline", "Pipeline"], ["clients", "Clients"]].map(([id, label]) => (
          <button key={id} type="button" className={`rounded-full px-3 py-1 text-sm ${tab === id ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === "tasks" ? (
        <div className="space-y-3">
          <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void api("/api/crm/tasks", { method: "POST", body: JSON.stringify({ title: task, kind: "Call/Follow Up" }) }).then(load); }}>
            <Input placeholder="Add task" value={task} onChange={(event) => setTask(event.target.value)} />
            <Button type="submit">Add task</Button>
          </form>
          <ul className="space-y-2">{tasks.map((item) => (
            <li key={item.id} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm">
              <input type="checkbox" checked={Boolean(item.done_at)} onChange={() => void api(`/api/crm/tasks/${item.id}/toggle`, { method: "POST" }).then(load)} />
              <span>{item.title}{item.client_name ? ` · ${item.client_name}` : ""}</span>
            </li>
          ))}</ul>
        </div>
      ) : null}
      {tab === "pipeline" ? (
        <div className="space-y-3">
          <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void api("/api/crm/contacts", { method: "POST", body: JSON.stringify({ name, stage: "New Lead" }) }).then(() => { setName(""); return load(); }); }}>
            <Input placeholder="Contact name" value={name} onChange={(event) => setName(event.target.value)} />
            <Button type="submit">Add</Button>
          </form>
          {contacts.length === 0 ? <p className="text-sm text-muted">No contacts yet. Add your first one and it lands in New Lead.</p> : (
            <div className="grid gap-3 md:grid-cols-3">
              {["New Lead", "Attempting Contact", "Contacted", "Appointment Set", "Quoted", "Application Taken"].map((stage) => (
                <section key={stage} className="rounded-2xl border border-line bg-card p-3">
                  <h2 className="text-sm font-medium">{stage}</h2>
                  {contacts.filter((contact) => contact.stage === stage).map((contact) => <p key={contact.id} className="mt-2 text-sm">{contact.name}</p>)}
                </section>
              ))}
            </div>
          )}
        </div>
      ) : null}
      {tab === "clients" ? <p className="text-sm text-muted">Clients come from policies in your book. Open Book of Business to add one.</p> : null}
    </div>
  );
}

export function LeaderboardPage() {
  const { agent } = useAuth();
  const [rows, setRows] = useState<Rank[]>([]);
  const [error, setError] = useState("");
  useEffect(() => { void api<{ rows: Rank[] }>("/api/leaderboard?timeframe=mtd").then((result) => setRows(result.rows)).catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load the leaderboard.")); }, []);
  const top = [rows[1], rows[0], rows[2]].filter(Boolean);
  return (
    <div className="space-y-4">
      <p className="text-xs uppercase tracking-[0.16em] text-muted">{agent?.brand.agencyLabel} · Leaderboard · Top sales reps · Annual premium · Plan year {new Date().getFullYear()}</p>
      <h1 className="font-display text-4xl">This month</h1>
      {error ? <Notice>{error}</Notice> : null}
      <div className="grid grid-cols-3 items-end gap-3">
        {top.map((row) => row ? <article key={row.id} className={`rounded-2xl border border-line bg-card p-3 text-center ${row.rank === 1 ? "py-8" : ""}`}><p className="text-xs text-muted">#{row.rank}</p><p className="font-medium">{row.name}</p><p>{formatMoney(row.premium)}</p></article> : <div key="empty" />)}
      </div>
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase text-muted"><tr><th>Rank</th><th>Producer</th><th>Premium</th><th>Policies</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id} className="border-t border-line"><td className="py-2">{row.rank}</td><td>{row.name}{row.you ? " · YOU" : ""}</td><td>{formatMoney(row.premium)}</td><td>{row.policies}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

type LicenseRow = { id: string; state: string; regulator: string; prelicensing: string; exam: string; application_fee: string; renewal: string; link: string; source_url: string; last_verified: string | null; verify_note: string };

export function LicensingPage() {
  const { agent } = useAuth();
  const canEdit = Boolean(agent?.platformOwner || agent?.teamRole === "manager");
  const [rows, setRows] = useState<LicenseRow[]>([]);
  const [tab, setTab] = useState("resident");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<LicenseRow | null>(null);
  async function load() {
    const result = await api<{ rows: LicenseRow[] }>("/api/licensing");
    setRows(result.rows);
  }
  useEffect(() => { void load(); }, []);
  const shown = rows.filter((row) => row.state.toLowerCase().includes(q.toLowerCase()) || row.regulator.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl">Licensing Center</h1>
      <p className="text-sm text-muted">Please verify every fee before you rely on it. Last verified dates are on each row. NIPR adds a $5.60 transaction fee on top of the state fee.</p>
      <div className="flex gap-2">
        <button type="button" className={`rounded-full px-3 py-1 text-sm ${tab === "resident" ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`} onClick={() => setTab("resident")}>Initial resident license</button>
        <button type="button" className={`rounded-full px-3 py-1 text-sm ${tab === "non" ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`} onClick={() => setTab("non")}>Non-resident license</button>
      </div>
      {tab === "non" ? (
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>Hold your resident license and NPN.</li>
          <li>Apply on NIPR at nipr.com.</li>
          <li>Check that state for extra steps, including fingerprints.</li>
          <li>Watch for the license, then record the number on your profile.</li>
        </ol>
      ) : null}
      <Input placeholder="Search states" value={q} onChange={(event) => setQ(event.target.value)} />
      <div className="overflow-x-auto">
        <table className="min-w-[1100px] w-full text-left text-sm">
          <thead className="text-xs uppercase text-muted"><tr>{["State", "Regulator", "Pre-licensing", "Exam", "License fee", "CE / renewal", "Open", ""].map((label) => <th key={label} className="py-2 pr-2">{label}</th>)}</tr></thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.id} className="border-t border-line align-top">
                <td className="py-2">{row.state}<div className="text-xs text-copper">{row.verify_note}{row.last_verified ? ` · last verified ${row.last_verified}` : ""}</div></td>
                <td>{row.regulator}</td>
                <td>{row.prelicensing}</td>
                <td>{row.exam}</td>
                <td>{row.application_fee}</td>
                <td>{row.renewal}</td>
                <td>{row.link ? <a className="text-teal" href={row.link} target="_blank" rel="noreferrer">Open</a> : "verify"}<div className="text-xs"><a className="text-muted" href={row.source_url} target="_blank" rel="noreferrer">Source</a></div></td>
                <td>{canEdit ? <button type="button" className="text-teal" onClick={() => setEditing(row)}>Edit</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing ? (
        <form className="grid gap-2 rounded-2xl border border-line bg-card p-4" onSubmit={(event) => {
          event.preventDefault();
          void api(`/api/licensing/${editing.id}`, { method: "PATCH", body: JSON.stringify({ prelicensing: editing.prelicensing, exam: editing.exam, applicationFee: editing.application_fee, renewal: editing.renewal, link: editing.link, verifyNote: editing.verify_note }) }).then(() => { setEditing(null); return load(); });
        }}>
          <p className="font-medium">Edit {editing.state}</p>
          <Input value={editing.prelicensing} onChange={(event) => setEditing({ ...editing, prelicensing: event.target.value })} />
          <Input value={editing.exam} onChange={(event) => setEditing({ ...editing, exam: event.target.value })} />
          <Input value={editing.application_fee} onChange={(event) => setEditing({ ...editing, application_fee: event.target.value })} />
          <Input value={editing.renewal} onChange={(event) => setEditing({ ...editing, renewal: event.target.value })} />
          <Input value={editing.link} onChange={(event) => setEditing({ ...editing, link: event.target.value })} />
          <Input value={editing.verify_note} onChange={(event) => setEditing({ ...editing, verify_note: event.target.value })} />
          <Button type="submit">Save state</Button>
        </form>
      ) : null}
    </div>
  );
}

export function WorksheetPage() {
  const [form, setForm] = useState({ clientName: "", spouse: "", email: "", phone: "", income: "", housing: "", why: "", smoker: "no", age: "", medications: "" });
  const [saved, setSaved] = useState("");
  const chips = ["Heart Attack", "Stroke", "Cancer", "COPD", "Arthritis", "Organ Failure", "Asthma", "Diabetes", "Anxiety", "Depression", "Felony", "DUI"];
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <form className="space-y-4 print:text-black" onSubmit={(event) => {
      event.preventDefault();
      void api<{ id: string }>("/api/worksheets", { method: "POST", body: JSON.stringify({ clientName: form.clientName, form: { ...form, conditions: picked } }) }).then((result) => setSaved(result.id));
    }}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted">Confidential</p>
          <h1 className="font-display text-4xl">Client worksheet</h1>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => { setForm({ clientName: "", spouse: "", email: "", phone: "", income: "", housing: "", why: "", smoker: "no", age: "", medications: "" }); setPicked([]); }}>Clear form</Button>
          <Button type="button" variant="outline" onClick={() => window.print()}>Export PDF</Button>
          <Button type="submit">Save to client record</Button>
        </div>
      </header>
      {saved ? <Notice tone="ok">Saved for this agent only. Worksheet details are not written to the audit log.</Notice> : null}
      <section className="grid gap-3 rounded-2xl border border-line bg-card p-4 sm:grid-cols-2">
        <h2 className="sm:col-span-2 font-display text-2xl">1. Client info</h2>
        <Input placeholder="Client name" value={form.clientName} onChange={(event) => setForm({ ...form, clientName: event.target.value })} required />
        <Input placeholder="Spouse" value={form.spouse} onChange={(event) => setForm({ ...form, spouse: event.target.value })} />
        <Input placeholder="Email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
        <Input placeholder="Phone" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
        <h2 className="sm:col-span-2 font-display text-2xl">2. Income</h2>
        <Input placeholder="Income" value={form.income} onChange={(event) => setForm({ ...form, income: event.target.value })} />
        <h2 className="sm:col-span-2 font-display text-2xl">3. Housing and expenses</h2>
        <Input placeholder="Mortgage, rent, debts, monthly bills" value={form.housing} onChange={(event) => setForm({ ...form, housing: event.target.value })} />
        <h2 className="sm:col-span-2 font-display text-2xl">6. Vitals</h2>
        <Input placeholder="Age" value={form.age} onChange={(event) => setForm({ ...form, age: event.target.value })} />
        <h2 className="sm:col-span-2 font-display text-2xl">9. Always ask about</h2>
        <div className="sm:col-span-2 flex flex-wrap gap-2">{chips.map((chip) => <button type="button" key={chip} className={`rounded-full px-3 py-1 text-sm ${picked.includes(chip) ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`} onClick={() => setPicked((current) => current.includes(chip) ? current.filter((item) => item !== chip) : [...current, chip])}>{chip}</button>)}</div>
        <h2 className="sm:col-span-2 font-display text-2xl">10. Why</h2>
        <Input className="sm:col-span-2" placeholder="Why coverage matters" value={form.why} onChange={(event) => setForm({ ...form, why: event.target.value })} />
      </section>
    </form>
  );
}
