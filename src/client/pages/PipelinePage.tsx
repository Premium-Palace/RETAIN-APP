import { useEffect, useState } from "react";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";
import { formatMoney } from "../../domain/values";

type Policy = { id: string; agentName: string; viewOnly: boolean; clientName: string; annualPremium: number; carrier: string; product: string; policyNumber: string; pipeline: string };
type Recruit = { id: string; name: string; city: string; state: string; stage: string; daysInStage: number; progress: number; compLevel: number };
type AgentRow = { id: string; name: string; email: string; role: string; teamName: string; compLevel: number; viewOnly: boolean };
type Node = { id: string; name: string; role: string; depth: number; children: Node[] };
type Desk = {
  scope: "full" | "direct";
  dashboard: { recruits: number; downline: number; stages: { stage: string; count: number }[] };
  recruits: Recruit[];
  agents: AgentRow[];
  hierarchy: Node;
  policies: Policy[];
};

const policyViews = ["Underwriting", "Approved", "Issue Paid", "Cancelled"] as const;
const stages = ["Outreach", "Studying", "Exam passed", "Contracting", "Training", "Active Agent"];

export function PipelinePage() {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState("");
  const [section, setSection] = useState<"policies" | "building">("policies");
  const [policy, setPolicy] = useState<(typeof policyViews)[number]>("Underwriting");
  const [tab, setTab] = useState("dashboard");
  const [name, setName] = useState("");

  async function load() {
    setDesk(await api<Desk>("/api/pipeline"));
  }

  useEffect(() => {
    void load().catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load the pipeline."));
  }, []);

  const policies = (desk?.policies ?? []).filter((row) => row.pipeline === policy);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl">Pipeline</h1>
          <p className="mt-2 max-w-2xl text-base text-muted">
            {desk?.scope === "full" ? "Your full downline, including nested teams." : "Your own recruits and the people directly under you."}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={pill(section === "policies")} onClick={() => setSection("policies")}>Policies</button>
          <button type="button" className={pill(section === "building")} onClick={() => { setSection("building"); setTab("dashboard"); }}>Building</button>
        </div>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {section === "policies" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {policyViews.map((item) => (
              <button key={item} type="button" className={pill(policy === item)} onClick={() => setPolicy(item)}>{item}</button>
            ))}
          </div>
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[720px] text-left text-base">
              <thead className="text-xs uppercase text-muted"><tr>{["Rep", "Client", "Premium", "Carrier", "Product", "Policy #"].map((label) => <th key={label} className="px-3 py-3">{label}</th>)}</tr></thead>
              <tbody>
                {policies.length === 0 ? <tr><td className="px-3 py-4 text-muted" colSpan={6}>Nothing in {policy}.</td></tr> : null}
                {policies.map((row) => (
                  <tr key={row.id} className="border-t border-line">
                    <td className="px-3 py-3">{row.agentName}{row.viewOnly ? " · view only" : ""}</td>
                    <td>{row.clientName}</td>
                    <td>{formatMoney(row.annualPremium)}</td>
                    <td>{row.carrier}</td>
                    <td>{row.product}</td>
                    <td>{row.policyNumber}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[["dashboard", "Dashboard"], ["pipeline", "Pipeline"], ["agents", "Agents"], ["hierarchy", "Hierarchy"]].map(([id, label]) => (
              <button key={id} type="button" className={pill(tab === id, true)} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>
          <form className="flex flex-wrap gap-2" onSubmit={(event) => {
            event.preventDefault();
            void api("/api/pipeline/recruits", { method: "POST", body: JSON.stringify({ name, stage: "Outreach" }) }).then(() => { setName(""); return load(); });
          }}>
            <Input className="h-11 max-w-sm text-base" placeholder="Add a recruit" value={name} onChange={(event) => setName(event.target.value)} />
            <Button type="submit">Add recruit</Button>
          </form>
          {tab === "dashboard" && desk ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <article className="rounded-2xl border border-line bg-card p-5">
                  <p className="text-xs uppercase tracking-wide text-muted">Recruits</p>
                  <p className="font-display text-5xl">{desk.dashboard.recruits}</p>
                </article>
                <article className="rounded-2xl border border-line bg-card p-5">
                  <p className="text-xs uppercase tracking-wide text-muted">Downline</p>
                  <p className="font-display text-5xl">{desk.dashboard.downline}</p>
                </article>
              </div>
              <ul className="grid gap-2 sm:grid-cols-2">
                {desk.dashboard.stages.map((stage) => (
                  <li key={stage.stage} className="flex items-center justify-between rounded-xl border border-line px-4 py-3 text-base">
                    <span>{stage.stage}</span>
                    <span className="font-medium">{stage.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {tab === "pipeline" ? (
            <div className="grid gap-3 md:grid-cols-3">
              {stages.map((stage) => (
                <section key={stage} className="rounded-2xl border border-line bg-card p-4">
                  <h2 className="text-base font-medium">{stage}</h2>
                  {(desk?.recruits ?? []).filter((recruit) => recruit.stage === stage).map((recruit) => (
                    <article key={recruit.id} className="mt-3 rounded-xl bg-paper p-3">
                      <p className="text-base font-medium">{recruit.name}</p>
                      <p className="text-sm text-muted">{recruit.city} {recruit.state} · {recruit.daysInStage} days · {Math.round(recruit.progress * 100)}%</p>
                    </article>
                  ))}
                </section>
              ))}
            </div>
          ) : null}
          {tab === "agents" ? (
            <ul className="space-y-2">
              {(desk?.agents ?? []).map((person) => (
                <li key={person.id} className="rounded-xl border border-line px-4 py-3 text-base">
                  <span className="font-medium">{person.name}</span>
                  <span className="text-muted"> · {person.role} · {person.teamName || "No team"} · {person.compLevel}%{person.viewOnly ? " · view only" : ""}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {tab === "hierarchy" && desk ? (
            <div className="rounded-2xl border border-line bg-card p-4">
              <Tree node={desk.hierarchy} />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Tree({ node }: { node: Node }) {
  return (
    <div className="text-base" style={{ marginLeft: node.depth ? 16 : 0 }}>
      <p className="py-1"><span className="font-medium">{node.name}</span> <span className="text-sm text-muted">{node.role}</span></p>
      {node.children.map((child) => <Tree key={child.id} node={child} />)}
    </div>
  );
}

function pill(active: boolean, ink = false) {
  if (!active) return "rounded-full border border-line px-3 py-1.5 text-sm";
  return ink
    ? "rounded-full bg-ink px-3 py-1.5 text-sm text-paper"
    : "rounded-full bg-teal px-3 py-1.5 text-sm text-[color:var(--color-on-accent,#0a0a0a)]";
}
