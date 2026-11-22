import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth";
import { KpiRow } from "../components/KpiRow";
import { Notice } from "../components/Shell";
import { Badge } from "../components/ui/badge";
import { ApiError, api } from "../lib/api";
import { formatDate } from "../../domain/values";
import type { Kpis, Policy } from "../types";

export function DashboardPage() {
  const { agent } = useAuth();
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [atRisk, setAtRisk] = useState<Policy[]>([]);
  const [pending, setPending] = useState<Policy[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      api<Kpis>("/api/kpis"),
      api<{ policies: Policy[] }>("/api/policies?view=at-risk&sort=grace_end&dir=asc"),
      api<{ policies: Policy[] }>("/api/policies?view=pending&sort=client_name&dir=asc"),
    ])
      .then(([nextKpis, risk, issuance]) => {
        setKpis(nextKpis);
        setAtRisk(risk.policies.slice(0, 5));
        setPending(issuance.policies.slice(0, 5));
      })
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load the desk."));
  }, []);

  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">{hello}, {agent?.name.split(" ")[0]}</h1>
        <p className="mt-2 max-w-2xl text-muted">
          {agent?.agencyName || "Your agency"} has {kpis ? kpis.total : "..."} policies in this book. Only you can see them.
        </p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {kpis ? <KpiRow kpis={kpis} /> : <p className="text-sm text-muted">Loading the morning numbers...</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Needs a call" href="/at-risk" empty="Nobody is at risk right now.">
          {atRisk.map((policy) => (
            <Row key={policy.id} name={policy.clientName} meta={`${policy.carrier} · grace ${formatDate(policy.graceEnd) || "not set"}`} badge={policy.status} />
          ))}
        </Panel>
        <Panel title="Waiting on issue" href="/pending" empty="No policies are pending issuance.">
          {pending.map((policy) => (
            <Row key={policy.id} name={policy.clientName} meta={`${policy.carrier} · ${policy.product || "Product not set"}`} badge={policy.status} />
          ))}
        </Panel>
      </div>
    </div>
  );
}

function Panel({ title, href, empty, children }: { title: string; href: string; empty: string; children: React.ReactNode }) {
  const list = Array.isArray(children) ? children : [children];
  const filled = list.some(Boolean);
  return (
    <section className="rounded-2xl border border-line bg-card p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-2xl">{title}</h2>
        <Link to={href} className="text-sm text-teal-dark">
          View all
        </Link>
      </div>
      <div className="mt-3 divide-y divide-line">{filled ? children : <p className="py-6 text-sm text-muted">{empty}</p>}</div>
    </section>
  );
}

function Row({ name, meta, badge }: { name: string; meta: string; badge: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div>
        <p className="font-medium">{name}</p>
        <p className="text-xs text-muted">{meta}</p>
      </div>
      <Badge tone={badge}>{badge}</Badge>
    </div>
  );
}
