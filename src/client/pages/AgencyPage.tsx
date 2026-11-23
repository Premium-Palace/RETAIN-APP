import { useEffect, useState } from "react";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";
import { formatMoney } from "../../domain/values";

type Summary = {
  premium: number;
  premiumDelta: number;
  dealDelta: number;
  averagePremium: number;
  averagePerDay: number;
  deals: number;
  averageDealsPerDay: number;
  agents: number;
  rows: { id: string; name: string; premium: number; dials: number; calls: number; appointments: number; presentations: number; deals: number; leadSpend: number; deposits: number; roi: number; average: number; viewOnly: boolean }[];
  mix: { carrier: string; amount: number; share: number }[];
};
type Eod = {
  date: string;
  writers: number;
  agents: number;
  monthProgress: number;
  sellingDaysLeft: number;
  rows: { id: string; name: string; dayPremium: number; dayDeals: number; weekPremium: number; monthPremium: number; goal: number; lastSale: string | null; dials: number; calls: number; appointments: number; presentations: number; leadSpend: number; viewOnly: boolean }[];
  sold: { agent: string; client: string; carrier: string; product: string; premium: number }[];
  bars: { day: string; premium: number }[];
};
type Policy = { id: string; agentName: string; viewOnly: boolean; clientName: string; phone: string; annualPremium: number; carrier: string; product: string; policyNumber: string; pipeline: string; soldDate: string; effectiveDate: string | null };
type Recruit = { id: string; name: string; email: string; phone: string; city: string; state: string; stage: string; compLevel: number; daysInStage: number; progress: number; examDate: string | null };

const frames = ["today", "yesterday", "wtd", "mtd", "last30", "ytd", "lastWeek", "lastMonth", "all"] as const;
const stages = ["Outreach", "Studying", "Exam passed", "Contracting", "Training", "Active Agent", "Archived"];

export function AgencyPage() {
  const [mode, setMode] = useState<"performance" | "building">("performance");
  const [tab, setTab] = useState("summary");
  const [frame, setFrame] = useState<(typeof frames)[number]>("mtd");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [eod, setEod] = useState<Eod | null>(null);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [recruits, setRecruits] = useState<Recruit[]>([]);
  const [error, setError] = useState("");
  const [writersOnly, setWritersOnly] = useState(true);
  const [name, setName] = useState("");

  useEffect(() => {
    const load = mode === "performance" && tab === "summary"
      ? api<Summary>(`/api/agency/summary?timeframe=${frame}`).then(setSummary)
      : mode === "performance" && tab === "eod"
        ? api<Eod>("/api/agency/eod").then(setEod)
        : mode === "performance"
          ? api<{ policies: Policy[] }>(`/api/agency/policies?timeframe=${frame}`).then((result) => setPolicies(result.policies))
          : api<{ recruits: Recruit[] }>("/api/agency/recruits").then((result) => setRecruits(result.recruits));
    void load.catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load Agency HQ."));
  }, [mode, tab, frame]);

  const rows = (summary?.rows ?? []).filter((row) => !writersOnly || row.premium > 0);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-4xl">Agency HQ</h1>
        <div className="flex gap-2">
          <button type="button" className={`rounded-full px-3 py-1 text-sm ${mode === "performance" ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`} onClick={() => { setMode("performance"); setTab("summary"); }}>Performance</button>
          <button type="button" className={`rounded-full px-3 py-1 text-sm ${mode === "building" ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`} onClick={() => { setMode("building"); setTab("dashboard"); }}>Building</button>
        </div>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {mode === "performance" ? (
        <div className="flex flex-wrap gap-2">
          {[["summary", "Agency Summary"], ["eod", "End of Day Report"], ["policies", "Agency Policies"]].map(([id, label]) => (
            <button key={id} type="button" className={`rounded-full px-3 py-1 text-sm ${tab === id ? "bg-ink text-paper" : "border border-line"}`} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {["dashboard", "pipeline", "agents", "hierarchy"].map((id) => (
            <button key={id} type="button" className={`rounded-full px-3 py-1 text-sm capitalize ${tab === id ? "bg-ink text-paper" : "border border-line"}`} onClick={() => setTab(id)}>{id}</button>
          ))}
        </div>
      )}
      {mode === "performance" && tab !== "eod" ? (
        <div className="flex flex-wrap gap-2">{frames.map((item) => <button key={item} type="button" className={`rounded-full px-2 py-1 text-xs uppercase ${frame === item ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`} onClick={() => setFrame(item)}>{item}</button>)}</div>
      ) : null}
      {mode === "performance" && tab === "summary" && summary ? (
        <div className="space-y-4">
          <section className="rounded-2xl border border-line bg-card p-5">
            <p className="text-xs uppercase tracking-wide text-muted">Total premium</p>
            <p className="font-display text-5xl">{formatMoney(summary.premium)}</p>
            <p className="mt-2 text-sm text-muted">{pct(summary.premiumDelta)} premium · {pct(summary.dealDelta)} deals vs the prior window · Avg {formatMoney(summary.averagePremium)} · {summary.deals} deals · {summary.agents} agents</p>
          </section>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl">Agent report</h2>
            <button type="button" className="text-sm text-teal" onClick={() => setWritersOnly((value) => !value)}>{writersOnly ? "Show all agents" : "Premium writers only"}</button>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="min-w-[900px] w-full text-left text-sm">
              <thead className="text-xs uppercase text-muted"><tr>{["Agent", "Premium", "Dials", "Calls", "Appts", "Pres.", "Deals", "Lead spend", "Deposits", "ROI", "Avg"].map((label) => <th key={label} className="px-2 py-2">{label}</th>)}</tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t border-line">
                    <td className="px-2 py-2">{row.name}{row.viewOnly ? " · view only" : ""}</td>
                    <td>{formatMoney(row.premium)}</td>
                    <td>{row.dials}</td>
                    <td>{row.calls}</td>
                    <td>{row.appointments}</td>
                    <td>{row.presentations}</td>
                    <td>{row.deals}</td>
                    <td>{formatMoney(row.leadSpend)}</td>
                    <td>{formatMoney(row.deposits)}</td>
                    <td>{pct(row.roi)}</td>
                    <td>{formatMoney(row.average)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2 className="font-display text-2xl">Carrier mix</h2>
          <ul className="space-y-2 text-sm">{summary.mix.map((row) => <li key={row.carrier}><div className="flex justify-between"><span>{row.carrier}</span><span>{formatMoney(row.amount)} · {pct(row.share)}</span></div><div className="h-2 rounded bg-paper"><div className="h-2 rounded bg-teal" style={{ width: `${row.share * 100}%` }} /></div></li>)}</ul>
        </div>
      ) : null}
      {mode === "performance" && tab === "eod" && eod ? (
        <div className="space-y-4">
          <p className="text-sm">{eod.writers} of {eod.agents} agents wrote on {eod.date} · {pct(eod.monthProgress)} of the monthly goal with {eod.sellingDaysLeft} selling days left.</p>
          <div className="flex h-28 items-end gap-1">{eod.bars.map((bar) => <div key={bar.day} title={bar.day} className="flex-1 rounded-t bg-teal" style={{ height: `${bar.premium ? Math.max(8, bar.premium / Math.max(...eod.bars.map((item) => item.premium), 1) * 100) : 2}%` }} />)}</div>
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="min-w-[800px] w-full text-left text-sm">
              <thead className="text-xs uppercase text-muted"><tr>{["Agent", "Day $", "Deals", "WTD $", "MTD $", "Goal", "Last sale", "Dials", "Calls"].map((label) => <th key={label} className="px-2 py-2">{label}</th>)}</tr></thead>
              <tbody>
                {eod.rows.map((row) => <tr key={row.id} className="border-t border-line"><td className="px-2 py-2">{row.name}</td><td>{formatMoney(row.dayPremium)}</td><td>{row.dayDeals}</td><td>{formatMoney(row.weekPremium)}</td><td>{formatMoney(row.monthPremium)}</td><td>{formatMoney(row.goal)}</td><td>{row.lastSale || "never"}</td><td>{row.dials}</td><td>{row.calls}</td></tr>)}
              </tbody>
            </table>
          </div>
          <h2 className="font-display text-2xl">Deals sold that day</h2>
          <ul className="text-sm">{eod.sold.map((row, index) => <li key={index}>{row.agent} · {row.client} · {row.carrier} · {row.product} · {formatMoney(row.premium)}</li>)}</ul>
        </div>
      ) : null}
      {mode === "performance" && tab === "policies" ? (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="min-w-[900px] w-full text-left text-sm">
            <thead className="text-xs uppercase text-muted"><tr>{["Sold", "Rep", "Client", "AP", "Carrier", "Product", "Policy #", "Status"].map((label) => <th key={label} className="px-2 py-2">{label}</th>)}</tr></thead>
            <tbody>
              {policies.map((row) => (
                <tr key={row.id} className="border-t border-line">
                  <td className="px-2 py-2">{row.soldDate}</td>
                  <td>{row.agentName}{row.viewOnly ? " · view only" : ""}</td>
                  <td>{row.clientName}<div className="text-xs text-muted">{row.phone}</div></td>
                  <td>{formatMoney(row.annualPremium)}</td>
                  <td>{row.carrier}</td>
                  <td>{row.product}</td>
                  <td>{row.policyNumber}</td>
                  <td>{row.pipeline}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {mode === "building" ? (
        <div className="space-y-4">
          <form className="flex flex-wrap gap-2" onSubmit={(event) => {
            event.preventDefault();
            void api("/api/agency/recruits", { method: "POST", body: JSON.stringify({ name, stage: "Outreach" }) }).then(() => api<{ recruits: Recruit[] }>("/api/agency/recruits")).then((result) => { setRecruits(result.recruits); setName(""); });
          }}>
            <Input placeholder="Add agent" value={name} onChange={(event) => setName(event.target.value)} />
            <Button type="submit">Add agent</Button>
          </form>
          {tab === "pipeline" ? (
            <div className="grid gap-3 md:grid-cols-3">
              {stages.filter((stage) => stage !== "Archived").map((stage) => (
                <section key={stage} className="rounded-2xl border border-line bg-card p-3">
                  <h3 className="text-sm font-medium">{stage}</h3>
                  {recruits.filter((recruit) => recruit.stage === stage).map((recruit) => (
                    <article key={recruit.id} className="mt-2 rounded-xl bg-paper p-2 text-sm">
                      <p className="font-medium">{recruit.name}</p>
                      <p className="text-xs text-muted">{recruit.city} {recruit.state} · {recruit.daysInStage} days · {Math.round(recruit.progress * 100)}%</p>
                    </article>
                  ))}
                </section>
              ))}
            </div>
          ) : (
            <ul className="space-y-2 text-sm">
              {recruits.map((recruit) => <li key={recruit.id} className="rounded-xl border border-line px-3 py-2">{recruit.name} · {recruit.stage} · {recruit.city} {recruit.state} · {recruit.compLevel}% · {recruit.daysInStage} days</li>)}
            </ul>
          )}
          <p className="text-xs uppercase tracking-wide text-muted">Your downline · view only</p>
        </div>
      ) : null}
    </div>
  );
}

function pct(value: number) {
  return `${Math.round(value * 100)}%`;
}
