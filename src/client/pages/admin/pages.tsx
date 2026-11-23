import { useEffect, useState } from "react";
import { useAuth } from "../../auth";
import { Notice } from "../../components/Shell";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { ApiError, api } from "../../lib/api";
import { formatDate } from "../../../domain/values";

type Account = {
  id: string;
  name: string;
  email: string;
  teamName: string | null;
  teamRole: string | null;
  standing: string;
  planLabel: string;
  subscriptionStatus: string;
  stripeStatus: string | null;
  renewalOrExpiry: string | null;
  signedUpAt: string;
  lastSignInAt: string | null;
  access: boolean;
  comp: { active: boolean; note: string; expiresAt: string | null } | null;
};

function useOwnerQuery<T>(path: string) {
  const { agent } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!agent?.platformOwner) return;
    api<T>(path)
      .then(setData)
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load this page."));
  }, [agent?.platformOwner, path, reloadKey]);

  return { data, error, setError, reload: () => setReloadKey((value) => value + 1) };
}

function PageTitle({ kicker, title, text }: { kicker: string; title: string; text: string }) {
  return (
    <header>
      <p className="text-xs uppercase tracking-[0.18em] text-muted">{kicker}</p>
      <h1 className="mt-2 font-display text-4xl">{title}</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">{text}</p>
    </header>
  );
}

export function AdminOverviewPage() {
  const { data, error } = useOwnerQuery<{
    accounts: number;
    active: number;
    paying: number;
    comped: number;
    trial: number;
    preview: number;
    locked: number;
    managers: number;
    billingMode: string;
  }>("/api/admin/overview");
  return (
    <div className="space-y-6">
      <PageTitle
        kicker="Owner"
        title="Overview"
        text="Counts for everyone on the service. Paying means a live $20 Stripe seat. Preview mode is shown separately so it is not counted as paid."
      />
      {error ? <Notice>{error}</Notice> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Accounts" value={data?.accounts} />
        <Stat label="Active" value={data?.active} />
        <Stat label="Paying" value={data?.paying} />
        <Stat label="Comped" value={data?.comped} />
        <Stat label="Trial" value={data?.trial} />
        <Stat label="Preview" value={data?.preview} />
        <Stat label="Locked" value={data?.locked} />
        <Stat label="Managers" value={data?.managers} />
      </div>
      {data ? <p className="text-sm text-muted">Billing mode: {data.billingMode}.</p> : null}
    </div>
  );
}

export function AdminAccountsPage() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const query = `/api/admin/accounts?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`;
  const { data, error } = useOwnerQuery<{ accounts: Account[] }>(query);
  return (
    <div className="space-y-4">
      <PageTitle kicker="Owner" title="Accounts" text="Everyone on the service. Search by name, email, or team, and filter by status." />
      {error ? <Notice>{error}</Notice> : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input aria-label="Search accounts" placeholder="Search name, email, or team" value={q} onChange={(event) => setQ(event.target.value)} />
        <select aria-label="Filter by status" className="h-10 rounded-lg border border-line bg-card px-3 text-sm" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="paying">Paying</option>
          <option value="comped">Comped</option>
          <option value="trial">Trial</option>
          <option value="preview">Preview</option>
          <option value="locked">Locked</option>
        </select>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-card">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Person</th>
              <th className="px-4 py-3 font-medium">Team</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Signed up</th>
              <th className="px-4 py-3 font-medium">Last sign-in</th>
            </tr>
          </thead>
          <tbody>
            {data?.accounts.map((account) => (
              <tr key={account.id} className="border-b border-line last:border-0">
                <td className="px-4 py-3">
                  <p className="font-medium">{account.name}</p>
                  <p className="text-muted">{account.email}</p>
                </td>
                <td className="px-4 py-3">{account.teamName ?? "No team"}</td>
                <td className="px-4 py-3">{account.teamRole ?? "None"}</td>
                <td className="px-4 py-3 capitalize">{account.standing}</td>
                <td className="px-4 py-3">{formatDate(account.signedUpAt.slice(0, 10))}</td>
                <td className="px-4 py-3">{account.lastSignInAt ? formatDate(account.lastSignInAt.slice(0, 10)) : "Not yet"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminSubscriptionsPage() {
  const { data, error } = useOwnerQuery<{
    billingMode: "preview" | "stripe";
    subscriptions: {
      id: string;
      name: string;
      email: string;
      planLabel: string;
      status: string;
      stripeStatus: string | null;
      renewalOrExpiry: string | null;
    }[];
  }>("/api/admin/subscriptions");
  return (
    <div className="space-y-4">
      <PageTitle
        kicker="Owner"
        title="Subscriptions"
        text={
          data?.billingMode === "stripe"
            ? "Paid seats are the $20 monthly Stripe plan. Stripe status is the subscription state stored for that account."
            : "This environment is in preview mode. Active preview seats are not paid Stripe subscriptions."
        }
      />
      {error ? <Notice>{error}</Notice> : null}
      <div className="overflow-x-auto rounded-2xl border border-line bg-card">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Person</th>
              <th className="px-4 py-3 font-medium">Plan</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Stripe</th>
              <th className="px-4 py-3 font-medium">Renewal or expiry</th>
            </tr>
          </thead>
          <tbody>
            {data?.subscriptions.map((row) => (
              <tr key={row.id} className="border-b border-line last:border-0">
                <td className="px-4 py-3">
                  <p className="font-medium">{row.name}</p>
                  <p className="text-muted">{row.email}</p>
                </td>
                <td className="px-4 py-3">{row.planLabel}</td>
                <td className="px-4 py-3 capitalize">{row.status}</td>
                <td className="px-4 py-3">{row.stripeStatus ?? "Preview mode"}</td>
                <td className="px-4 py-3">{row.renewalOrExpiry ? formatDate(row.renewalOrExpiry.slice(0, 10)) : "Not on file"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminAccessPage() {
  const { data, error, setError, reload } = useOwnerQuery<{ accounts: Account[] }>("/api/admin/accounts");
  const [info, setInfo] = useState("");
  const [pending, setPending] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { note: string; expiresAt: string }>>({});

  async function grant(userId: string) {
    const draft = drafts[userId] ?? { note: "", expiresAt: "" };
    setPending(userId);
    setError("");
    setInfo("");
    try {
      await api("/api/admin/comp", {
        method: "POST",
        body: JSON.stringify({ agentId: userId, note: draft.note, expiresAt: draft.expiresAt || null }),
      });
      setInfo("Complimentary access saved.");
      reload();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not grant access.");
    } finally {
      setPending("");
    }
  }

  async function revoke(userId: string) {
    setPending(userId);
    setError("");
    setInfo("");
    try {
      await api(`/api/admin/comp/${userId}/revoke`, { method: "POST" });
      setInfo("Complimentary access revoked. Their book was not deleted.");
      reload();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not revoke access.");
    } finally {
      setPending("");
    }
  }

  return (
    <div className="space-y-4">
      <PageTitle kicker="Owner" title="Free access" text="Grant or revoke complimentary access. A note and an expiry date are optional. Invited agents still need their own seat unless you comp them too." />
      {error ? <Notice>{error}</Notice> : null}
      {info ? <Notice tone="ok">{info}</Notice> : null}
      <div className="space-y-3">
        {data?.accounts.map((account) => {
          const draft = drafts[account.id] ?? { note: "", expiresAt: "" };
          return (
            <article key={account.id} className="rounded-2xl border border-line bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{account.name}</p>
                  <p className="text-sm text-muted">{account.email}</p>
                </div>
                {account.comp?.active ? (
                  <p className="inline-flex rounded-full border border-teal/40 bg-teal/10 px-2 py-0.5 text-xs font-medium text-teal-dark">
                    Complimentary access
                  </p>
                ) : (
                  <p className="text-xs uppercase tracking-wide text-muted">{account.standing}</p>
                )}
              </div>
              {account.comp?.active ? (
                <div className="mt-3 space-y-2 text-sm">
                  {account.comp.note ? <p>{account.comp.note}</p> : null}
                  <p className="text-muted">{account.comp.expiresAt ? `Through ${formatDate(account.comp.expiresAt.slice(0, 10))}` : "No expiry date."}</p>
                  <Button type="button" size="sm" variant="outline" disabled={pending === account.id} onClick={() => void revoke(account.id)}>
                    Revoke
                  </Button>
                </div>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_180px_auto]">
                  <Input aria-label={`Note for ${account.email}`} placeholder="Optional note" value={draft.note} onChange={(event) => setDrafts({ ...drafts, [account.id]: { ...draft, note: event.target.value } })} />
                  <Input aria-label={`Expiry for ${account.email}`} type="date" value={draft.expiresAt} onChange={(event) => setDrafts({ ...drafts, [account.id]: { ...draft, expiresAt: event.target.value } })} />
                  <Button type="button" size="sm" disabled={pending === account.id} onClick={() => void grant(account.id)}>
                    Grant free access
                  </Button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function AdminManagersPage() {
  const { data, error } = useOwnerQuery<{
    managers: {
      id: string;
      name: string;
      email: string;
      teamName: string | null;
      planLabel: string;
      standing: string;
      downline: { id: string; name: string; email: string; standing: string; planLabel: string; policies: number; atRisk: number; pending: number }[];
    }[];
  }>("/api/admin/managers");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <PageTitle kicker="Owner" title="Managers" text="Each manager and the agents on their team. Counts only. Client names are not shown here." />
      {error ? <Notice>{error}</Notice> : null}
      <div className="space-y-3">
        {data?.managers.map((manager) => {
          const expanded = open === manager.id;
          return (
            <article key={manager.id} className="rounded-2xl border border-line bg-card">
              <button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : manager.id)}>
                <span>
                  <span className="block font-medium">{manager.name}</span>
                  <span className="text-sm text-muted">{manager.email} · {manager.teamName ?? "No team"} · {manager.planLabel}</span>
                </span>
                <span className="text-sm text-muted">{expanded ? "Hide" : "Downline"}</span>
              </button>
              {expanded ? (
                <div className="border-t border-line px-4 py-3">
                  {manager.downline.length === 0 ? (
                    <p className="text-sm text-muted">No agents on this team yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {manager.downline.map((agent) => (
                        <li key={agent.id} className="rounded-xl bg-paper px-3 py-2 text-sm">
                          <p className="font-medium">{agent.name}</p>
                          <p className="text-muted">
                            {agent.email} · {agent.standing} · {agent.planLabel} · {agent.policies} policies · {agent.atRisk} at risk · {agent.pending} pending
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function AdminAuditPage() {
  const [action, setAction] = useState("all");
  const { data, error } = useOwnerQuery<{ audit: { id: string; action: string; note: string; created_at: string; actor_email?: string; target_email?: string }[] }>(
    `/api/admin/audit?action=${encodeURIComponent(action)}`,
  );
  const labels: Record<string, string> = {
    grant: "Granted complimentary access",
    revoke: "Revoked complimentary access",
    make_manager: "Made a team manager",
  };
  return (
    <div className="space-y-4">
      <PageTitle kicker="Owner" title="Audit log" text="Grants, revokes, and role changes. Newest first." />
      {error ? <Notice>{error}</Notice> : null}
      <select aria-label="Filter audit actions" className="h-10 rounded-lg border border-line bg-card px-3 text-sm" value={action} onChange={(event) => setAction(event.target.value)}>
        <option value="all">All actions</option>
        <option value="grant">Grants</option>
        <option value="revoke">Revokes</option>
        <option value="make_manager">Role changes</option>
      </select>
      <ul className="space-y-2">
        {data?.audit.length ? (
          data.audit.map((item) => (
            <li key={item.id} className="rounded-xl border border-line bg-card px-4 py-3 text-sm">
              <p>{labels[item.action] ?? item.action} for {item.target_email ?? "someone"}.</p>
              <p className="text-muted">
                {item.actor_email ?? "Owner"} at {item.created_at.slice(0, 16).replace("T", " ")}
                {item.note ? `. ${item.note}` : ""}
              </p>
            </li>
          ))
        ) : (
          <li className="text-sm text-muted">No matching audit events.</li>
        )}
      </ul>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <p className="font-display text-3xl">{value ?? "..."}</p>
    </div>
  );
}
