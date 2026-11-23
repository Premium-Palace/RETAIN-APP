import { Fragment, useEffect, useState } from "react";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";
import { formatMoney } from "../../domain/values";
import { dayOfYear } from "../../domain/pipeline";

type Snapshot = {
  greetingName: string;
  dayOfYear: number;
  goal: number;
  compLevel: number;
  advancePercent: number;
  advanceMonths: number;
  heroPremium: number;
  pipeline: { total: number; advance: number; backend: number };
  cards: Record<string, number>;
  series: { day: string; actual: number; projected: number }[];
  heatmap: { day: string; value: number; future: boolean }[];
  days: { day: string; dials: number; answers: number; presentations: number; appointments: number; deals: number; premium: number; lead_spend: number; deposits: number }[];
  expenses: { id: string; amount: number; category: string; note: string; spent_on: string }[];
  mix: { carrier: string; submitted: number; issued: number }[];
  pnl: { month: string; deposited: number; expenses: number }[];
};

const pills = [["wtd", "WTD"], ["mtd", "MTD"], ["ytd", "YTD"], ["lastWeek", "Last wk"], ["lastMonth", "Last mo"], ["all", "All time"], ["custom", "Custom"]] as const;

export function TrackerPage({ onKpi }: { onKpi: (day: string) => void }) {
  const { agent } = useAuth();
  const [hero, setHero] = useState<"annual" | "mtd">("annual");
  const [frame, setFrame] = useState<(typeof pills)[number][0]>("mtd");
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [goal, setGoal] = useState("");
  const [openDays, setOpenDays] = useState(false);
  const [expense, setExpense] = useState({ amount: "", category: "Licensing", note: "", spentOn: new Date().toISOString().slice(0, 10) });
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";

  async function load() {
    const params = new URLSearchParams({ hero, timeframe: frame });
    setData(await api<Snapshot>(`/api/tracker?${params}`));
  }

  useEffect(() => {
    void load().catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load the tracker."));
  }, [hero, frame]);

  const maxHeat = Math.max(1, ...(data?.heatmap.map((cell) => cell.value) ?? [1]));

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-4xl">{hello}, {data?.greetingName || agent?.name.split(" ")[0]}</h1>
        <p className="text-sm text-muted">{new Date().toLocaleDateString()} · Day {data?.dayOfYear || dayOfYear(new Date().toISOString().slice(0, 10))} / 365</p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      <section className="rounded-2xl border border-line bg-card p-5">
        <div className="flex gap-2">
          <Pill active={hero === "annual"} onClick={() => setHero("annual")}>Annual</Pill>
          <Pill active={hero === "mtd"} onClick={() => setHero("mtd")}>Month to date</Pill>
        </div>
        <p className="mt-4 font-display text-5xl">{formatMoney(data?.heroPremium || 0)}</p>
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          void api("/api/goal", { method: "POST", body: JSON.stringify({ monthlyGoal: Number(goal) }) }).then(load);
        }}>
          <label className="text-sm">Set your monthly goal
            <Input className="mt-1" inputMode="decimal" placeholder={String(data?.goal || 0)} value={goal} onChange={(event) => setGoal(event.target.value)} />
          </label>
          <Button type="submit" variant="outline">Save goal</Button>
        </form>
        <AreaChart points={data?.series ?? []} />
      </section>
      <section className="rounded-2xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Pipeline value</h2>
        <p className="mt-1 text-sm text-muted">Commission written and not yet received. Advance is {data?.advancePercent ?? 75}% paid at issue over {data?.advanceMonths ?? 9} months. Backend is the rest. Your comp level is {data?.compLevel ?? 0}%.</p>
        <Bar label="Advance" value={data?.pipeline.advance || 0} total={data?.pipeline.total || 1} />
        <Bar label="Backend" value={data?.pipeline.backend || 0} total={data?.pipeline.total || 1} />
      </section>
      <section>
        <h2 className="font-display text-2xl">Activity</h2>
        <div className="mt-2 flex flex-wrap gap-1">
          {(data?.heatmap ?? []).map((cell) => (
            <button key={cell.day} type="button" disabled={cell.future} title={cell.day} onClick={() => onKpi(cell.day)} className="h-4 w-4 rounded-sm disabled:opacity-20" style={{ background: heatColor(cell.value, maxHeat) }} />
          ))}
        </div>
        <p className="mt-1 text-xs text-muted">Less to more. Click a day to log KPIs. Future days stay closed.</p>
      </section>
      <div className="flex flex-wrap gap-2">
        {pills.map(([value, label]) => <Pill key={value} active={frame === value} onClick={() => setFrame(value)}>{label}</Pill>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card label="Premium sold" value={formatMoney(data?.cards.premium || 0)} />
        <Card label="Deals" value={String(data?.cards.deals || 0)} />
        <Card label="Total commission earned" value={formatMoney(data?.cards.commissionEarned || 0)} />
        <Card label="Commission deposited" value={formatMoney(data?.cards.commissionDeposited || 0)} />
        <Card label="Average deal size" value={formatMoney(data?.cards.averageDeal || 0)} />
        <Card label="Lead spend" value={formatMoney(data?.cards.leadSpend || 0)} />
        <Card label="CPA" value={formatMoney(data?.cards.cpa || 0)} />
        <Card label="ROI" value={`${Math.round((data?.cards.roi || 0) * 100)}%`} />
        <Card label="Answers / inbound calls" value={String(data?.cards.answers || 0)} />
        <Card label="Presentations" value={String(data?.cards.presentations || 0)} />
        <Card label="Presentation to close" value={`${Math.round((data?.cards.presentationClose || 0) * 100)}%`} />
        <Card label="Conversation to close" value={`${Math.round((data?.cards.conversationClose || 0) * 100)}%`} />
      </div>
      <section className="rounded-2xl border border-line bg-card p-4">
        <button type="button" className="font-display text-2xl" onClick={() => setOpenDays((value) => !value)}>{openDays ? "Hide" : "Show"} detailed KPIs</button>
        {openDays ? (
          <table className="mt-3 w-full text-left text-xs">
            <thead><tr>{["Day", "Date", "Dials", "Answers", "Presentations", "Appts", "Deals", "AP written", "Lead spend", "Deposits"].map((label) => <th key={label} className="py-2 pr-2">{label}</th>)}</tr></thead>
            <tbody>
              {weekGroups(data?.days ?? []).map(([week, rows]) => (
                <Fragment key={week}>
                  {rows.map((row) => (
                    <tr key={row.day} className="border-t border-line">
                      <td className="py-2">{row.day.slice(8)}</td>
                      <td>{row.day}</td>
                      <td>{row.dials}</td>
                      <td>{row.answers}</td>
                      <td>{row.presentations}</td>
                      <td>{row.appointments}</td>
                      <td>{row.deals}</td>
                      <td>{formatMoney(row.premium)}</td>
                      <td>{formatMoney(row.lead_spend)}</td>
                      <td>{formatMoney(row.deposits)}</td>
                    </tr>
                  ))}
                  <tr key={`${week}-total`} className="border-t border-line font-medium">
                    <td className="py-2" colSpan={2}>Week total</td>
                    <td>{rows.reduce((sum, row) => sum + Number(row.dials), 0)}</td>
                    <td>{rows.reduce((sum, row) => sum + Number(row.answers), 0)}</td>
                    <td>{rows.reduce((sum, row) => sum + Number(row.presentations), 0)}</td>
                    <td>{rows.reduce((sum, row) => sum + Number(row.appointments), 0)}</td>
                    <td>{rows.reduce((sum, row) => sum + Number(row.deals), 0)}</td>
                    <td>{formatMoney(rows.reduce((sum, row) => sum + Number(row.premium), 0))}</td>
                    <td>{formatMoney(rows.reduce((sum, row) => sum + Number(row.lead_spend), 0))}</td>
                    <td>{formatMoney(rows.reduce((sum, row) => sum + Number(row.deposits), 0))}</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>
      <section className="rounded-2xl border border-line bg-card p-4">
        <h2 className="font-display text-2xl">Expenses</h2>
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(event) => {
          event.preventDefault();
          void api("/api/expenses", { method: "POST", body: JSON.stringify({ ...expense, amount: Number(expense.amount) }) }).then(() => { setExpense({ ...expense, amount: "", note: "" }); return load(); });
        }}>
          <Input className="max-w-[120px]" placeholder="Amount" value={expense.amount} onChange={(event) => setExpense({ ...expense, amount: event.target.value })} />
          <select className="h-10 rounded-lg border border-line bg-card px-2" value={expense.category} onChange={(event) => setExpense({ ...expense, category: event.target.value })}>
            {["Licensing", "E&O Insurance", "Software", "Continuing Ed", "Travel", "Marketing", "Equipment", "Other"].map((item) => <option key={item}>{item}</option>)}
          </select>
          <Input placeholder="Note" value={expense.note} onChange={(event) => setExpense({ ...expense, note: event.target.value })} />
          <Input type="date" value={expense.spentOn} onChange={(event) => setExpense({ ...expense, spentOn: event.target.value })} />
          <Button type="submit">Add</Button>
        </form>
        <ul className="mt-3 text-sm">{(data?.expenses ?? []).map((item) => <li key={item.id}>{item.spent_on} · {item.category} · {formatMoney(item.amount)} · {item.note}</li>)}</ul>
      </section>
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-card p-4">
          <h2 className="font-display text-2xl">Profit and loss</h2>
          <div className="mt-3 flex h-32 items-end gap-1">
            {(data?.pnl ?? []).map((month) => (
              <div key={month.month} className="flex flex-1 items-end gap-0.5">
                <div className="w-1/2 bg-teal" style={{ height: `${barHeight(month.deposited, data?.pnl ?? [])}%` }} title="Deposited" />
                <div className="w-1/2 bg-copper" style={{ height: `${barHeight(month.expenses, data?.pnl ?? [])}%` }} title="Expenses" />
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-card p-4">
          <h2 className="font-display text-2xl">Carrier mix MTD</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {(data?.mix ?? []).map((row) => (
              <li key={row.carrier}>
                <div className="flex justify-between"><span>{row.carrier}</span><span>{row.issued}/{row.submitted}</span></div>
                <div className="h-2 rounded bg-paper"><div className="h-2 rounded bg-teal" style={{ width: `${row.submitted ? (row.issued / row.submitted) * 100 : 0}%` }} /></div>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

function AreaChart({ points }: { points: { day: string; actual: number; projected: number }[] }) {
  if (!points.length) return <p className="mt-4 text-sm text-muted">No premium in this window yet.</p>;
  const max = Math.max(1, ...points.flatMap((point) => [point.actual, point.projected]));
  const width = 640;
  const height = 160;
  const step = width / Math.max(1, points.length - 1);
  const line = (key: "actual" | "projected") => points.map((point, index) => `${index * step},${height - (point[key] / max) * height}`).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mt-4 h-40 w-full">
      <polyline fill="none" stroke="currentColor" className="text-teal" strokeWidth="3" points={line("actual")} />
      <polyline fill="none" stroke="currentColor" className="text-muted" strokeDasharray="4 4" strokeWidth="2" points={line("projected")} />
    </svg>
  );
}

function Bar({ label, value, total }: { label: string; value: number; total: number }) {
  return (
    <div className="mt-3">
      <div className="flex justify-between text-sm"><span>{label}</span><span>{formatMoney(value)}</span></div>
      <div className="mt-1 h-3 rounded bg-paper"><div className="h-3 rounded bg-teal" style={{ width: `${Math.min(100, (value / total) * 100)}%` }} /></div>
    </div>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return <article className="rounded-2xl border border-line bg-card p-4"><p className="text-xs uppercase tracking-wide text-muted">{label}</p><p className="mt-2 font-display text-2xl">{value}</p></article>;
}

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={`rounded-full px-3 py-1 text-sm ${active ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line"}`}>{children}</button>;
}

function weekGroups<T extends { day: string }>(days: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const row of days) {
    const date = new Date(`${row.day}T00:00:00Z`);
    const weekday = date.getUTCDay();
    const monday = new Date(date);
    monday.setUTCDate(date.getUTCDate() - (weekday === 0 ? 6 : weekday - 1));
    const key = monday.toISOString().slice(0, 10);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()];
}

function heatColor(value: number, max: number) {
  const step = value / max;
  if (!value) return "rgba(212,175,55,0.12)";
  return `rgba(212,175,55,${0.25 + step * 0.75})`;
}

function barHeight(value: number, rows: { deposited: number; expenses: number }[]) {
  const max = Math.max(1, ...rows.flatMap((row) => [row.deposited, row.expenses]));
  return (value / max) * 100;
}
