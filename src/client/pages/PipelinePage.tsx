import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";
import { formatMoney } from "../../domain/values";

type Status = "Underwriting" | "Approved" | "Issue Paid" | "Cancelled";
type Policy = {
  id: string;
  agentId: string;
  agentName: string;
  viewOnly: boolean;
  clientName: string;
  phone: string;
  carrier: string;
  product: string;
  policyNumber: string;
  pipeline: Status;
  soldDate: string;
  effectiveDate: string | null;
  annualPremium: number;
  daysInStatus: number;
  needsAttention: boolean;
};
type AgentRow = { id: string; name: string; submitted: number; underwriting: number; approved: number; issuePaid: number; cancelled: number; premium: number };
type Desk = {
  view: "mine" | "downline";
  canSeeDownline: boolean;
  summary: { premium: number; deals: number; averagePremium: number; byStatus: { status: Status; count: number; premium: number }[] };
  attention: Policy[];
  series: { day: string; premium: number }[];
  agents: AgentRow[];
  policies: Policy[];
};

const frames = ["today", "yesterday", "wtd", "mtd", "last30", "ytd", "lastWeek", "lastMonth", "all", "custom"] as const;
const nextStatus: Record<Status, Status[]> = {
  Underwriting: ["Approved", "Cancelled"],
  Approved: ["Issue Paid", "Cancelled"],
  "Issue Paid": ["Cancelled"],
  Cancelled: [],
};

export function PipelinePage() {
  const { agent } = useAuth();
  const manager = Boolean(agent?.platformOwner || agent?.teamRole === "manager");
  const [view, setView] = useState<"mine" | "downline">("mine");
  const [frame, setFrame] = useState<(typeof frames)[number]>("mtd");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState<Status | "">("");
  const [agentId, setAgentId] = useState("");
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams({ view, timeframe: frame, from, to });
    if (agentId) params.set("agentId", agentId);
    void api<Desk>(`/api/pipeline?${params}`)
      .then(setDesk)
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load My Pipeline."));
  }, [view, frame, from, to, agentId]);

  const policies = (desk?.policies ?? []).filter((row) => !status || row.pipeline === status);
  const maxBar = Math.max(...(desk?.series.map((point) => point.premium) ?? [1]), 1);

  async function move(row: Policy, pipeline: Status) {
    await api(`/api/deals/${row.id}`, { method: "PATCH", body: JSON.stringify({ pipeline }) });
    const params = new URLSearchParams({ view, timeframe: frame, from, to });
    if (agentId) params.set("agentId", agentId);
    setDesk(await api<Desk>(`/api/pipeline?${params}`));
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl">My Pipeline</h1>
          <p className="mt-2 text-base text-muted">{view === "mine" ? "Your own policies." : "Every agent in your downline."} Log a deal with Submit Deal.</p>
        </div>
        <div className="inline-flex rounded-full border border-line p-1">
          <button type="button" className={segment(view === "mine")} onClick={() => { setView("mine"); setAgentId(""); }}>My Policies</button>
          {manager ? <button type="button" className={segment(view === "downline")} onClick={() => setView("downline")}>My Downline</button> : null}
        </div>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        {frames.map((item) => (
          <button key={item} type="button" className={`rounded-full px-2 py-1 text-xs uppercase ${frame === item ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`} onClick={() => setFrame(item)}>{item}</button>
        ))}
        {frame === "custom" ? (
          <>
            <Input type="date" aria-label="From" value={from} onChange={(event) => setFrom(event.target.value)} />
            <Input type="date" aria-label="To" value={to} onChange={(event) => setTo(event.target.value)} />
          </>
        ) : null}
      </div>
      {desk ? (
        <>
          <section className="rounded-2xl border border-line bg-card p-5">
            <p className="text-xs uppercase tracking-wide text-muted">Premium in the pipeline</p>
            <p className="font-display text-5xl">{formatMoney(desk.summary.premium)}</p>
            <p className="mt-2 text-sm text-muted">{desk.summary.deals} active deals · average {formatMoney(desk.summary.averagePremium)}</p>
          </section>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {desk.summary.byStatus.map((item) => (
              <button key={item.status} type="button" className={`rounded-2xl border p-4 text-left ${status === item.status ? "border-teal bg-teal/10" : "border-line bg-card"}`} onClick={() => setStatus((current) => current === item.status ? "" : item.status)}>
                <p className="text-xs uppercase tracking-wide text-muted">{item.status}</p>
                <p className="mt-2 font-display text-3xl">{item.count}</p>
                <p className="text-sm text-muted">{formatMoney(item.premium)}</p>
              </button>
            ))}
          </div>
          <div className="flex h-28 items-end gap-1" aria-label="Premium by day">
            {desk.series.map((point) => <div key={point.day} title={`${point.day} ${formatMoney(point.premium)}`} className="flex-1 rounded-t bg-teal" style={{ height: `${point.premium ? Math.max(8, (point.premium / maxBar) * 100) : 2}%` }} />)}
          </div>
          {view === "mine" && desk.attention.length ? (
            <section className="rounded-2xl border border-copper/40 bg-copper/10 p-4">
              <h2 className="font-display text-2xl">Needs attention</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {desk.attention.map((row) => <li key={row.id}>{row.clientName} · approved {row.daysInStatus} days · {formatMoney(row.annualPremium)} still unpaid</li>)}
              </ul>
            </section>
          ) : null}
          {view === "downline" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-2xl">By agent</h2>
                <label className="text-sm text-muted">Agent
                  <select className="ml-2 h-10 rounded-lg border border-line bg-card px-3 text-ink" aria-label="Filter by agent" value={agentId} onChange={(event) => setAgentId(event.target.value)}>
                    <option value="">All agents</option>
                    {desk.agents.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                  </select>
                </label>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-line">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="text-xs uppercase text-muted"><tr>{["Agent", "Submitted", "Underwriting", "Approved", "Issue paid", "Cancelled", "Premium"].map((label) => <th key={label} className="px-3 py-3">{label}</th>)}</tr></thead>
                  <tbody>
                    {desk.agents.map((person) => (
                      <tr key={person.id} className="cursor-pointer border-t border-line" onClick={() => setAgentId(person.id)}>
                        <td className="px-3 py-3 font-medium">{person.name}</td>
                        <td>{person.submitted}</td>
                        <td>{person.underwriting}</td>
                        <td>{person.approved}</td>
                        <td>{person.issuePaid}</td>
                        <td>{person.cancelled}</td>
                        <td>{formatMoney(person.premium)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="text-xs uppercase text-muted"><tr>{["Sold", ...(view === "downline" ? ["Rep"] : []), "Client", "Premium", "Carrier", "Status", "Days", ""].map((label) => <th key={label || "actions"} className="px-3 py-3">{label}</th>)}</tr></thead>
              <tbody>
                {policies.length === 0 ? <tr><td className="px-3 py-4 text-muted" colSpan={8}>No policies in this window.</td></tr> : null}
                {policies.map((row) => (
                  <tr key={row.id} className="border-t border-line">
                    <td className="px-3 py-3">{row.soldDate}</td>
                    {view === "downline" ? <td className="px-3 py-3">{row.agentName}{row.viewOnly ? " · view only" : ""}</td> : null}
                    <td className="px-3 py-3"><p className="font-medium">{row.clientName}</p><p className="text-xs text-muted">{row.policyNumber}</p></td>
                    <td className="px-3 py-3">{formatMoney(row.annualPremium)}</td>
                    <td className="px-3 py-3">{row.carrier}</td>
                    <td className="px-3 py-3">{row.pipeline}{row.needsAttention ? " · unpaid" : ""}</td>
                    <td className="px-3 py-3">{row.daysInStatus}</td>
                    <td className="px-3 py-3">
                      {row.viewOnly ? null : (
                        <div className="flex flex-wrap gap-2">
                          {nextStatus[row.pipeline].map((pipeline) => (
                            <button key={pipeline} type="button" className="text-teal" onClick={() => void move(row, pipeline)}>{pipeline === "Issue Paid" ? "Mark issue paid" : pipeline === "Approved" ? "Mark approved" : pipeline === "Cancelled" ? "Cancel" : pipeline}</button>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}

function segment(active: boolean) {
  return `rounded-full px-3 py-1.5 text-sm ${active ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "text-muted"}`;
}
