import { useEffect, useState } from "react";
import { Notice } from "../../components/Shell";
import { ApiError, api } from "../../lib/api";
import { formatMoney } from "../../../domain/values";

type Desk = {
  teams: { id: string; name: string }[];
  agents: { id: string; name: string; teamName: string; role: string; submitted: number; premium: number }[];
  summary: { premium: number; byStatus: { status: string; count: number }[] };
  policies: { id: string; agentName: string; clientName: string; pipeline: string; annualPremium: number; carrier: string }[];
  recruits: { id: string; name: string; stage: string; owner: string }[];
  hierarchy: { id: string; name: string; depth: number; people: string[]; children: Desk["hierarchy"] }[];
};

export function AdminPlatformPage() {
  const [view, setView] = useState<"policies" | "building">("policies");
  const [tab, setTab] = useState("pipeline");
  const [teamId, setTeamId] = useState("");
  const [agentId, setAgentId] = useState("");
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams({ timeframe: "all", teamId, agentId });
    void api<Desk>(`/api/admin/pipeline?${params}`)
      .then(setDesk)
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load the platform pipeline."));
  }, [teamId, agentId]);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.18em] text-muted">Owner</p>
          <h1 className="mt-2 font-display text-4xl">Platform pipeline</h1>
          <p className="mt-2 text-sm text-muted">Every agent and team on Retain.</p>
        </div>
        <div className="inline-flex rounded-full border border-line p-1">
          <button type="button" className={pill(view === "policies")} onClick={() => setView("policies")}>Policies</button>
          <button type="button" className={pill(view === "building")} onClick={() => setView("building")}>Building</button>
        </div>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <select aria-label="Team" className="h-10 rounded-lg border border-line bg-card px-3 text-sm" value={teamId} onChange={(event) => { setTeamId(event.target.value); setAgentId(""); }}>
          <option value="">All teams</option>
          {desk?.teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select>
        <select aria-label="Agent" className="h-10 rounded-lg border border-line bg-card px-3 text-sm" value={agentId} onChange={(event) => setAgentId(event.target.value)}>
          <option value="">All agents</option>
          {desk?.agents.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
      </div>
      {view === "policies" && desk ? (
        <div className="space-y-4">
          <p className="font-display text-4xl">{formatMoney(desk.summary.premium)}</p>
          <div className="grid gap-3 sm:grid-cols-4">
            {desk.summary.byStatus.map((item) => (
              <article key={item.status} className="rounded-2xl border border-line bg-card p-4">
                <p className="text-xs uppercase text-muted">{item.status}</p>
                <p className="font-display text-3xl">{item.count}</p>
              </article>
            ))}
          </div>
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-muted"><tr>{["Agent", "Client", "Status", "Premium", "Carrier"].map((label) => <th key={label} className="px-3 py-3">{label}</th>)}</tr></thead>
              <tbody>
                {desk.policies.slice(0, 40).map((row) => (
                  <tr key={row.id} className="border-t border-line"><td className="px-3 py-2">{row.agentName}</td><td>{row.clientName}</td><td>{row.pipeline}</td><td>{formatMoney(row.annualPremium)}</td><td>{row.carrier}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      {view === "building" && desk ? (
        <div className="space-y-4">
          <div className="flex gap-2">
            {["pipeline", "agents", "hierarchy"].map((id) => (
              <button key={id} type="button" className={pill(tab === id)} onClick={() => setTab(id)}>{id}</button>
            ))}
          </div>
          {tab === "pipeline" ? (
            <div className="grid gap-3 md:grid-cols-3">
              {["Outreach", "Studying", "Exam passed", "Contracting", "Training", "Active Agent"].map((stage) => (
                <section key={stage} className="rounded-2xl border border-line bg-card p-3">
                  <h2 className="text-sm font-medium">{stage}</h2>
                  {desk.recruits.filter((row) => row.stage === stage).map((row) => <p key={row.id} className="mt-2 text-sm">{row.name} · {row.owner}</p>)}
                </section>
              ))}
            </div>
          ) : null}
          {tab === "agents" ? (
            <ul className="space-y-2 text-sm">{desk.agents.map((person) => <li key={person.id} className="rounded-xl border border-line px-3 py-2">{person.name} · {person.role} · {person.teamName || "No team"} · {person.submitted} submitted · {formatMoney(person.premium)}</li>)}</ul>
          ) : null}
          {tab === "hierarchy" ? <Hierarchy nodes={desk.hierarchy} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function Hierarchy({ nodes }: { nodes: Desk["hierarchy"] }) {
  return (
    <ul className="space-y-2">
      {nodes.map((node) => (
        <li key={node.id} className="rounded-xl border border-line px-3 py-2" style={{ marginLeft: node.depth * 16 }}>
          <p className="font-medium">{node.name}</p>
          <p className="text-sm text-muted">{node.people.join(", ") || "No members"}</p>
          {node.children.length ? <Hierarchy nodes={node.children} /> : null}
        </li>
      ))}
    </ul>
  );
}

function pill(active: boolean) {
  return `rounded-full px-3 py-1.5 text-sm capitalize ${active ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`;
}
