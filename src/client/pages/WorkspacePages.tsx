import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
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
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<LicenseRow | null>(null);
  async function load() {
    const result = await api<{ rows: LicenseRow[] }>("/api/licensing");
    setRows(result.rows);
  }
  useEffect(() => { void load(); }, []);
  const shown = useMemo(
    () => rows.filter((row) => `${row.state} ${row.regulator}`.toLowerCase().includes(q.trim().toLowerCase())),
    [rows, q],
  );
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

  function reveal(id: string) {
    setOpenId(id);
    setEditing(null);
    window.setTimeout(() => {
      document.getElementById(`license-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 40);
  }

  function jump(letter: string) {
    const match = shown.find((row) => row.state.toUpperCase().startsWith(letter));
    if (match) reveal(match.id);
  }

  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl">Licensing Center</h1>
      <p className="max-w-3xl text-base text-muted">Please verify every fee before you rely on it. Each state shows the last verified date when you open it. NIPR adds a $5.60 transaction fee on top of the state fee.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`rounded-full px-3 py-1.5 text-base ${tab === "resident" ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`} onClick={() => setTab("resident")}>Initial resident license</button>
        <button type="button" className={`rounded-full px-3 py-1.5 text-base ${tab === "non" ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`} onClick={() => setTab("non")}>Non-resident license</button>
      </div>
      {tab === "non" ? (
        <ol className="list-decimal space-y-2 pl-5 text-base leading-relaxed">
          <li>Hold your resident license and NPN.</li>
          <li>Apply on NIPR at nipr.com.</li>
          <li>Check that state for extra steps, including fingerprints.</li>
          <li>Watch for the license, then record the number on your profile.</li>
        </ol>
      ) : null}
      <div className="sticky top-0 z-20 -mx-4 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Input className="h-11 text-base sm:max-w-xs" placeholder="Search states" aria-label="Search states" value={q} onChange={(event) => setQ(event.target.value)} />
          <select
            aria-label="Jump to a state"
            className="h-11 rounded-lg border border-line bg-card px-3 text-base"
            value=""
            onChange={(event) => {
              const id = event.target.value;
              if (id) reveal(id);
            }}
          >
            <option value="">Jump to a state</option>
            {rows.map((row) => <option key={row.id} value={row.id}>{row.state}</option>)}
          </select>
          <p className="text-sm text-muted">{shown.length} states</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-1" aria-label="Jump by letter">
          {letters.map((letter) => {
            const enabled = shown.some((row) => row.state.toUpperCase().startsWith(letter));
            return (
              <button key={letter} type="button" disabled={!enabled} onClick={() => jump(letter)} className="h-9 w-9 rounded-md text-sm font-medium enabled:hover:bg-teal/15 disabled:text-muted/40">{letter}</button>
            );
          })}
        </div>
        <div className="mt-3 hidden grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))_2rem] gap-4 px-4 text-xs font-semibold uppercase tracking-wide text-muted sm:grid">
          <span>State</span>
          <span>License fee</span>
          <span>Exam fee</span>
          <span>Renewal</span>
          <span />
        </div>
      </div>
      <div className="space-y-3">
        {shown.length === 0 ? <p className="text-base text-muted">No state matches that search.</p> : null}
        {shown.map((row) => {
          const open = openId === row.id;
          const fees = readFees(row);
          return (
            <article key={row.id} id={`license-${row.id}`} className="scroll-mt-44 rounded-2xl border border-line bg-card">
              <button type="button" className="grid w-full grid-cols-1 gap-3 px-4 py-4 text-left sm:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))_2rem] sm:items-center sm:gap-4 sm:py-5" aria-expanded={open} onClick={() => { setOpenId(open ? null : row.id); setEditing(null); }}>
                <span>
                  <span className="block text-xl font-semibold leading-tight">{row.state}</span>
                  <span className="mt-1 block text-base text-muted">{row.regulator}</span>
                </span>
                <FeeBit label="License fee" value={fees.license} />
                <FeeBit label="Exam fee" value={fees.exam} />
                <FeeBit label="Renewal" value={fees.cycle} />
                <ChevronDown className={`h-5 w-5 justify-self-end text-muted transition-transform ${open ? "rotate-180" : ""}`} />
              </button>
              {open ? (
                <div className="grid gap-4 border-t border-line px-4 py-5 md:grid-cols-3">
                  <section className="space-y-3">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-teal">Requirements</h2>
                    <Field label="Pre-licensing"><RichText text={row.prelicensing} /></Field>
                    <Field label="Exam"><RichText text={row.exam} /></Field>
                  </section>
                  <section className="space-y-3">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-teal">Fees</h2>
                    <Field label="Exam fee"><MoneyOrPill value={fees.exam} /></Field>
                    <Field label="License fee"><MoneyOrPill value={fees.license} /></Field>
                    <Field label="NIPR fee"><MoneyOrPill value={fees.nipr} /></Field>
                    <p className="text-base leading-relaxed text-muted"><RichText text={row.application_fee} /></p>
                  </section>
                  <section className="space-y-3">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-teal">Renewal</h2>
                    <Field label="Cycle"><MoneyOrPill value={fees.cycle} /></Field>
                    <Field label="Continuing education"><RichText text={row.renewal} /></Field>
                    <p className="text-sm text-muted">{row.verify_note}{row.last_verified ? ` · last verified ${row.last_verified}` : ""}</p>
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      {row.link ? <a className="text-teal underline" href={row.link} target="_blank" rel="noreferrer">Regulator</a> : <VerifyPill />}
                      {row.source_url ? <a className="text-teal underline" href={row.source_url} target="_blank" rel="noreferrer">Source</a> : null}
                      {canEdit ? <button type="button" className="text-teal underline" onClick={() => setEditing(row)}>Edit</button> : null}
                    </div>
                  </section>
                  {editing?.id === row.id ? (
                    <form className="grid gap-2 md:col-span-3" onSubmit={(event) => {
                      event.preventDefault();
                      void api(`/api/licensing/${editing.id}`, { method: "PATCH", body: JSON.stringify({ prelicensing: editing.prelicensing, exam: editing.exam, applicationFee: editing.application_fee, renewal: editing.renewal, link: editing.link, verifyNote: editing.verify_note }) }).then(() => { setEditing(null); return load(); });
                    }}>
                      <p className="font-medium">Edit {editing.state}</p>
                      <Input aria-label="Pre-licensing" value={editing.prelicensing} onChange={(event) => setEditing({ ...editing, prelicensing: event.target.value })} />
                      <Input aria-label="Exam" value={editing.exam} onChange={(event) => setEditing({ ...editing, exam: event.target.value })} />
                      <Input aria-label="License fee" value={editing.application_fee} onChange={(event) => setEditing({ ...editing, application_fee: event.target.value })} />
                      <Input aria-label="Renewal" value={editing.renewal} onChange={(event) => setEditing({ ...editing, renewal: event.target.value })} />
                      <Input aria-label="Regulator link" value={editing.link} onChange={(event) => setEditing({ ...editing, link: event.target.value })} />
                      <Input aria-label="Verify note" value={editing.verify_note} onChange={(event) => setEditing({ ...editing, verify_note: event.target.value })} />
                      <Button type="submit">Save state</Button>
                    </form>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}

function FeeBit({ label, value }: { label: string; value: string }) {
  return (
    <span className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted sm:sr-only">{label}</span>
      <MoneyOrPill value={value} />
    </span>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-sm font-medium text-muted">{label}</p>
      <div className="mt-1 text-base leading-relaxed">{children}</div>
    </div>
  );
}

function VerifyPill() {
  return <span className="mx-0.5 inline-flex items-center rounded-full border border-line bg-paper px-2 py-0.5 align-middle text-xs font-medium uppercase tracking-wide text-muted">Verify</span>;
}

function MoneyOrPill({ value }: { value: string }) {
  return /^verify$/i.test(value.trim()) ? <VerifyPill /> : <span className="text-base font-medium">{value}</span>;
}

function RichText({ text }: { text: string }) {
  const parts = text.split(/(\bverify\b)/gi);
  return (
    <span>
      {parts.map((part, index) => (/^verify$/i.test(part) ? <VerifyPill key={index} /> : <span key={index}>{part}</span>))}
    </span>
  );
}

function readFees(row: LicenseRow) {
  const beforeNipr = row.application_fee.split(/NIPR/i)[0] ?? row.application_fee;
  return {
    license: firstMoney(beforeNipr) || (/retaliatory/i.test(beforeNipr) ? "Retaliatory" : "verify"),
    exam: /fee:\s*verify/i.test(row.exam) ? "verify" : firstMoney(row.exam) || "verify",
    nipr: row.application_fee.match(/NIPR adds a (\$[\d,]+(?:\.\d{2})?)/i)?.[1] ?? "verify",
    cycle: /biennial/i.test(row.renewal) ? "Biennial" : /annual/i.test(row.renewal) ? "Annual" : /triennial/i.test(row.renewal) ? "Triennial" : "verify",
  };
}

function firstMoney(text: string) {
  return text.match(/\$[\d,]+(?:\.\d{2})?/)?.[0] ?? "";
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
