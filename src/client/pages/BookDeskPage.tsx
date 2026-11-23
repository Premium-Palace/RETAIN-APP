import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";
import { formatMoney } from "../../domain/values";

type Deal = {
  id: string;
  clientName: string;
  phone: string;
  carrier: string;
  product: string;
  policyNumber: string;
  pipeline: string;
  soldDate: string;
  effectiveDate: string | null;
  annualPremium: number;
  needsCancel: boolean;
};

const frames = [
  ["ytd", "YTD"],
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["wtd", "WTD"],
  ["mtd", "MTD"],
  ["last30", "Last 30"],
  ["lastWeek", "Last week"],
  ["lastMonth", "Last month"],
  ["all", "All time"],
  ["custom", "Custom"],
] as const;

export function BookDeskPage() {
  const { agent } = useAuth();
  const team = agent?.brand.agencyLabel || "Premium Palace";
  const [timeframe, setTimeframe] = useState<(typeof frames)[number][0]>("ytd");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [carrier, setCarrier] = useState("");
  const [pipeline, setPipeline] = useState("");
  const [q, setQ] = useState("");
  const [deals, setDeals] = useState<Deal[]>([]);
  const [error, setError] = useState("");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Deal | null>(null);

  async function load() {
    const params = new URLSearchParams({ timeframe, carrier, pipeline, q, from, to });
    const result = await api<{ deals: Deal[] }>(`/api/deals?${params}`);
    setDeals(result.deals);
  }

  useEffect(() => {
    void load().catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load the book."));
    setPage(1);
  }, [timeframe, carrier, pipeline, q, from, to]);

  const carriers = useMemo(() => [...new Set(deals.map((deal) => deal.carrier))].sort(), [deals]);
  const counts = {
    underwriting: deals.filter((deal) => deal.pipeline === "Underwriting").length,
    approved: deals.filter((deal) => deal.pipeline === "Approved").length,
    issued: deals.filter((deal) => deal.pipeline === "Issue Paid").length,
  };
  const pages = Math.max(1, Math.ceil(deals.length / pageSize));
  const view = deals.slice((page - 1) * pageSize, page * pageSize);

  function exportCsv() {
    const header = ["Date sold", "Client", "Phone", "Annual premium", "Carrier", "Product", "Policy #", "Status", "Effective"];
    const lines = deals.map((deal) => [deal.soldDate, deal.clientName, deal.phone, deal.annualPremium, deal.carrier, deal.product, deal.policyNumber, deal.pipeline, deal.effectiveDate || ""].join(","));
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "book-of-business.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function issuePaid(id: string) {
    await api(`/api/deals/${id}/issue-paid`, { method: "POST" });
    await load();
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-4xl">Book of Business · {agent?.name.split(" ")[0]}</h1>
        <p className="mt-1 text-xs uppercase tracking-[0.16em] text-muted">{team} · Life insurance</p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Pill active={pipeline === ""} onClick={() => setPipeline("")}>All policies</Pill>
        <Pill active={pipeline === "underwriting"} onClick={() => setPipeline("underwriting")}>Underwriting</Pill>
        <Pill active={pipeline === "approved"} onClick={() => setPipeline("approved")}>Approved & pending <span className="ml-1 rounded-full bg-teal px-1.5 text-xs text-[color:var(--color-on-accent,#0a0a0a)]">{counts.approved}</span></Pill>
        <Pill active={pipeline === "issued"} onClick={() => setPipeline("issued")}>Fully issued</Pill>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs uppercase tracking-wide text-muted">Timeframe
          <select className="h-10 rounded-lg border border-line bg-card px-3 text-sm normal-case text-ink" value={timeframe} onChange={(event) => setTimeframe(event.target.value as typeof timeframe)}>
            {frames.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {timeframe === "custom" ? (
          <>
            <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
            <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </>
        ) : null}
        <label className="grid gap-1 text-xs uppercase tracking-wide text-muted">Carrier
          <select className="h-10 rounded-lg border border-line bg-card px-3 text-sm normal-case text-ink" value={carrier} onChange={(event) => setCarrier(event.target.value)}>
            <option value="">All carriers</option>
            {carriers.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <Input className="max-w-xs" placeholder="Search client, policy #, phone" value={q} onChange={(event) => setQ(event.target.value)} />
        <Button type="button" variant="outline" onClick={exportCsv}>Export CSV</Button>
        <Link className="inline-flex h-10 items-center rounded-lg border border-line px-4 text-sm" to="/import">Import CSV</Link>
      </div>
      <section className="overflow-x-auto rounded-2xl border border-line bg-card">
        <p className="px-4 pt-3 text-xs uppercase tracking-wide text-muted">Policies {view.length} of {deals.length}</p>
        <table className="min-w-[1100px] w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              {["Date sold", "Client", "Annual premium", "Carrier", "Product", "Policy #", "Status", "Effective", "Actions"].map((label) => (
                <th key={label} className="px-3 py-3 font-medium">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.map((deal) => (
              <tr key={deal.id} className="border-t border-line">
                <td className="px-3 py-3">{deal.soldDate}</td>
                <td className="px-3 py-3">
                  <p className="font-medium">{deal.clientName}</p>
                  <a className="text-teal" href={`tel:${deal.phone}`}>{deal.phone}</a>
                </td>
                <td className="px-3 py-3">{formatMoney(deal.annualPremium)}</td>
                <td className="px-3 py-3">{deal.carrier}</td>
                <td className="px-3 py-3">{deal.product}</td>
                <td className="px-3 py-3">{deal.policyNumber}</td>
                <td className="px-3 py-3"><StatusBadge status={deal.pipeline} /></td>
                <td className="px-3 py-3">{deal.effectiveDate || ""}</td>
                <td className="px-3 py-3">
                  <div className="flex gap-2">
                    {deal.pipeline !== "Issue Paid" && deal.pipeline !== "Cancelled" ? (
                      <button type="button" className="text-teal" onClick={() => void issuePaid(deal.id)}>✓ Mark issue paid</button>
                    ) : null}
                    <button type="button" className="text-muted" onClick={() => setEditing(deal)}>Edit</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select className="h-9 rounded-lg border border-line bg-card px-2" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>
          {[25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
        <Button type="button" variant="outline" size="sm" onClick={() => setPage(1)}>First</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setPage((value) => Math.max(1, value - 1))}>Prev</Button>
        <span>Page {page} of {pages}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => setPage((value) => Math.min(pages, value + 1))}>Next</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setPage(pages)}>Last</Button>
      </div>
      <EditDeal deal={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
    </div>
  );
}

function EditDeal({ deal, onClose, onSaved }: { deal: Deal | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<Deal | null>(deal);
  useEffect(() => setForm(deal), [deal]);
  if (!form) return null;
  return (
    <Dialog open={Boolean(deal)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogTitle>Edit policy</DialogTitle>
        <form className="mt-4 grid gap-3" onSubmit={(event) => {
          event.preventDefault();
          void api(`/api/deals/${form.id}`, { method: "PATCH", body: JSON.stringify(form) }).then(onSaved);
        }}>
          <Input value={form.carrier} onChange={(event) => setForm({ ...form, carrier: event.target.value })} />
          <Input value={form.product} onChange={(event) => setForm({ ...form, product: event.target.value })} />
          <select className="h-10 rounded-lg border border-line bg-card px-3" value={form.pipeline} onChange={(event) => setForm({ ...form, pipeline: event.target.value })}>
            {["Underwriting", "Approved", "Issue Paid", "Cancelled"].map((status) => <option key={status}>{status}</option>)}
          </select>
          <Button type="submit">Save</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={`rounded-full px-3 py-1.5 text-sm ${active ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "border border-line bg-card"}`}>{children}</button>;
}

function StatusBadge({ status }: { status: string }) {
  const tone = status === "Underwriting" ? "bg-amber-500/20 text-amber-200" : status === "Approved" ? "bg-purple-400/20 text-purple-200" : status === "Issue Paid" ? "bg-emerald-400/20 text-emerald-200" : "bg-slate-500/30 text-slate-300";
  return <span className={`rounded-full px-2 py-1 text-xs ${tone}`}>{status}</span>;
}
