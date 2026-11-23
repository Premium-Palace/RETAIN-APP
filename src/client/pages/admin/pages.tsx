import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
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
  teamId: string | null;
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
      <OverviewPeople />
    </div>
  );
}

function OverviewPeople() {
  const { data, error } = useOwnerQuery<{
    teams: { id: string; name: string; email: string; teamId: string | null; teamName: string | null; teamParentId: string | null; standing: string; planLabel: string; downline: { id: string; name: string; email: string; standing: string; planLabel: string }[] }[];
    unassigned: { id: string; name: string; email: string; standing: string; planLabel: string }[];
  }>("/api/admin/overview");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="space-y-3">
      <h2 className="font-display text-2xl">Accounts</h2>
      {error ? <Notice>{error}</Notice> : null}
      {data?.teams.filter((manager) => !manager.teamParentId || !data.teams.some((item) => item.teamId && item.teamId === manager.teamParentId)).map((manager) => {
        const expanded = open === manager.id;
        return (
          <article key={manager.id} className="rounded-2xl border border-line bg-card">
            <button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : manager.id)}>
              <span>
                <span className="block font-medium">{manager.name}</span>
                <span className="text-sm text-muted">{manager.teamName} · {manager.standing} · {manager.planLabel}</span>
              </span>
              <span className="text-sm text-muted">{expanded ? "Hide" : "Downline"}</span>
            </button>
            {expanded ? (
              <ul className="border-t border-line px-4 py-3">
                {manager.downline.length === 0 ? <li className="text-sm text-muted">No agents on this team yet.</li> : manager.downline.map((agent) => (
                  <li key={agent.id} className="py-1 text-sm">
                    {agent.name} · {agent.standing} · {agent.planLabel}
                  </li>
                ))}
                {data.teams.filter((child) => child.teamParentId && child.teamParentId === manager.teamId).map((child) => (
                  <li key={child.id} className="mt-2 rounded-xl bg-paper px-3 py-2 text-sm">
                    <p className="font-medium">{child.name} · manager · {child.teamName}</p>
                    <p className="text-muted">{child.standing} · {child.planLabel}</p>
                    {child.downline.map((agent) => (
                      <p key={agent.id} className="mt-1">{agent.name} · {agent.standing} · {agent.planLabel}</p>
                    ))}
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        );
      })}
      {data?.unassigned.length ? (
        <article className="rounded-2xl border border-line bg-card px-4 py-3">
          <h3 className="font-medium">No team</h3>
          <ul className="mt-2">
            {data.unassigned.map((account) => (
              <li key={account.id} className="py-1 text-sm">{account.name} · {account.standing} · {account.planLabel}</li>
            ))}
          </ul>
        </article>
      ) : null}
    </section>
  );
}

export function AdminAccountsPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const query = `/api/admin/accounts?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`;
  const { data, error } = useOwnerQuery<{ accounts: Account[] }>(query);
  return (
    <div className="space-y-4">
      <PageTitle kicker="Owner" title="Users" text="Everyone on the platform. Search by name, email, or team, then open a profile to edit it." />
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
          <option value="disabled">Disabled</option>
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
              <tr key={account.id} className="cursor-pointer border-b border-line last:border-0 hover:bg-paper" onClick={() => navigate(`/admin/accounts/${account.id}`)}>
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
      teamId: string | null;
      teamParentId: string | null;
      downline: { id: string; name: string; email: string; standing: string; planLabel: string; policies: number; atRisk: number; pending: number }[];
    }[];
  }>("/api/admin/managers");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <PageTitle kicker="Owner" title="Managers" text="Each manager and the agents on their team. Counts only. Client names are not shown here." />
      {error ? <Notice>{error}</Notice> : null}
      <div className="space-y-3">
        {data?.managers.filter((manager) => !manager.teamParentId || !data.managers.some((item) => item.teamId && item.teamId === manager.teamParentId)).map((manager) => {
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
                  <ul className="mt-2 space-y-2">
                    {data.managers.filter((child) => child.teamParentId && child.teamParentId === manager.teamId).map((child) => (
                      <li key={child.id} className="rounded-xl border border-line px-3 py-2 text-sm">
                        <p className="font-medium">{child.name} · manager</p>
                        <p className="text-muted">{child.email} · {child.teamName} · {child.planLabel}</p>
                        {child.downline.map((agent) => (
                          <p key={agent.id} className="mt-1 text-muted">{agent.name} · {agent.policies} policies · {agent.atRisk} at risk · {agent.pending} pending</p>
                        ))}
                      </li>
                    ))}
                  </ul>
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

type Detail = Account & {
  phone: string;
  disabled: boolean;
  emailNeedsReview: boolean;
  planLabel: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  cancelAtPeriodEnd: boolean;
  audit: { id: string; action: string; note: string; old_value?: string; new_value?: string; created_at: string; actor_email?: string }[];
};

export function AccountDetailPage() {
  const { accountId = "" } = useParams();
  const navigate = useNavigate();
  const { data, error, setError, reload } = useOwnerQuery<Detail>(`/api/admin/accounts/${accountId}`);
  const [info, setInfo] = useState("");
  const [confirm, setConfirm] = useState<null | { title: string; run: () => Promise<void> }>(null);
  const [profile, setProfile] = useState({ name: "", email: "", phone: "" });
  const [role, setRole] = useState<"agent" | "manager">("agent");
  const [teamId, setTeamId] = useState("");
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [note, setNote] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [trialEnd, setTrialEnd] = useState("");
  const [resetUrl, setResetUrl] = useState("");
  const [plan, setPlan] = useState("$20/month");
  const [stripeNote, setStripeNote] = useState("");

  useEffect(() => {
    if (!data) return;
    setProfile({ name: data.name, email: data.email, phone: data.phone });
    setRole(data.teamRole === "manager" ? "manager" : "agent");
    setTeamId(data.teamId ?? "");
  }, [data]);

  useEffect(() => {
    api<{ managers: { teamId: string | null; teamName: string | null }[] }>("/api/admin/managers")
      .then((result) => {
        const seen = new Map<string, string>();
        for (const manager of result.managers) {
          if (manager.teamId && manager.teamName) seen.set(manager.teamId, manager.teamName);
        }
        setTeams([...seen.entries()].map(([id, name]) => ({ id, name })));
      })
      .catch(() => undefined);
  }, []);

  function ask(title: string, run: () => Promise<void>) {
    setConfirm({ title, run });
  }

  async function saveProfile() {
    setError("");
    setInfo("");
    await api(`/api/admin/accounts/${accountId}`, { method: "PATCH", body: JSON.stringify(profile) });
    setInfo("Profile saved.");
    reload();
  }

  async function saveRole(nextTeam: string | null, nextRole: "agent" | "manager") {
    setError("");
    setInfo("");
    await api(`/api/admin/accounts/${accountId}/role`, { method: "POST", body: JSON.stringify({ role: nextRole, teamId: nextTeam }) });
    setInfo(nextTeam ? "Role and team saved." : "Removed from the team.");
    reload();
  }

  const stripeOff = !data?.stripeSubscriptionId;

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-paper md:bg-ink/40">
      <div className="min-h-full bg-paper px-4 py-6 md:ml-auto md:min-h-dvh md:w-[min(40rem,100%)] md:border-l md:border-line md:px-6">
        <button type="button" className="text-sm text-muted" onClick={() => navigate("/admin/accounts")}>Back to accounts</button>
        <h1 className="mt-3 font-display text-4xl">Account</h1>
        {error ? <div className="mt-3"><Notice>{error}</Notice></div> : null}
        {info ? <div className="mt-3"><Notice tone="ok">{info}</Notice></div> : null}
        {!data ? <p className="mt-4 text-sm text-muted">Loading account...</p> : (
          <div className="mt-4 space-y-4">
            {data.emailNeedsReview ? <Notice>This email was changed by an admin and needs review before it is treated as confirmed.</Notice> : null}
            <section className="rounded-2xl border border-line bg-card p-4">
              <h2 className="font-display text-2xl">Profile</h2>
              <div className="mt-3 grid gap-2">
                <Input aria-label="Name" value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} />
                <Input aria-label="Email" value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })} />
                <Input aria-label="Phone" value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} />
                <Button type="button" onClick={() => ask("Save this profile?", saveProfile)}>Save profile</Button>
              </div>
            </section>
            <section className="rounded-2xl border border-line bg-card p-4">
              <h2 className="font-display text-2xl">Role and team</h2>
              <div className="mt-3 grid gap-2">
                <select aria-label="Role" className="h-10 rounded-lg border border-line bg-card px-3 text-sm" value={role} onChange={(event) => setRole(event.target.value === "manager" ? "manager" : "agent")}>
                  <option value="agent">Agent</option>
                  <option value="manager">Manager</option>
                </select>
                <select aria-label="Team" className="h-10 rounded-lg border border-line bg-card px-3 text-sm" value={teamId} onChange={(event) => setTeamId(event.target.value)}>
                  <option value="">No team</option>
                  {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                </select>
                <Button type="button" onClick={() => ask("Save role and team?", () => saveRole(teamId || null, role))}>Save role</Button>
              </div>
            </section>
            <section className="rounded-2xl border border-line bg-card p-4">
              <h2 className="font-display text-2xl">Status</h2>
              <p className="mt-2 text-sm text-muted">{data.disabled ? "Suspended. Sign-in is blocked. The book is still stored." : "Active. Sign-in is allowed."}</p>
              <Button type="button" className="mt-3" variant="outline" onClick={() => ask(data.disabled ? "Enable sign-in?" : "Disable sign-in? The book stays.", async () => {
                await api(`/api/admin/accounts/${accountId}/status`, { method: "POST", body: JSON.stringify({ disabled: !data.disabled }) });
                setInfo(data.disabled ? "Account enabled." : "Account disabled.");
                reload();
              })}>
                {data.disabled ? "Mark active" : "Suspend"}
              </Button>
            </section>
            <section id="subscription" className="rounded-2xl border border-line bg-card p-4">
              <h2 className="font-display text-2xl">Subscription</h2>
              <p className="mt-2 text-sm">{data.planLabel} · {data.subscriptionStatus}</p>
              <p className="text-sm text-muted">{data.renewalOrExpiry ? `Renewal or expiry ${formatDate(data.renewalOrExpiry.slice(0, 10))}` : "No renewal date on file."}</p>
              {data.comp?.active ? <p className="mt-2 text-sm text-teal-dark">Complimentary access{data.comp.note ? `: ${data.comp.note}` : ""}</p> : null}
              <div className="mt-3 grid gap-2">
                <Input aria-label="Comp note" placeholder="Optional note" value={note} onChange={(event) => setNote(event.target.value)} />
                <Input aria-label="Comp expiry" type="date" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => ask("Grant complimentary access?", async () => {
                    await api("/api/admin/comp", { method: "POST", body: JSON.stringify({ agentId: accountId, note, expiresAt: expiresAt || null }) });
                    setInfo("Complimentary access saved.");
                    reload();
                  })}>Grant complimentary</Button>
                  <Button type="button" variant="outline" onClick={() => ask("Revoke complimentary access?", async () => {
                    await api(`/api/admin/comp/${accountId}/revoke`, { method: "POST" });
                    setInfo("Complimentary access revoked.");
                    reload();
                  })}>Revoke</Button>
                </div>
                <Input aria-label="Trial end" type="date" value={trialEnd} onChange={(event) => setTrialEnd(event.target.value)} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={() => ask("Extend the trial to that date?", async () => {
                    await api(`/api/admin/accounts/${accountId}/trial`, { method: "POST", body: JSON.stringify({ action: "extend", endsAt: trialEnd }) });
                    setInfo("Trial updated.");
                    reload();
                  })}>Extend trial</Button>
                  <Button type="button" variant="outline" onClick={() => ask("Reset the trial?", async () => {
                    await api(`/api/admin/accounts/${accountId}/trial`, { method: "POST", body: JSON.stringify({ action: "reset" }) });
                    setInfo("Trial reset.");
                    reload();
                  })}>Reset trial</Button>
                </div>
                <p className="text-sm text-muted">Stripe customer: {data.stripeCustomerId ?? "None"}</p>
                <p className="text-sm text-muted">Stripe subscription: {data.stripeSubscriptionId ?? "None"}{data.cancelAtPeriodEnd ? " (cancels at period end)" : ""}</p>
                <p className="text-sm text-muted">Card numbers are never stored or shown. Changes go through Stripe.</p>
              <label className="grid gap-1 text-sm">Plan
                <select aria-label="Plan" className="h-10 rounded-lg border border-line bg-card px-3" value={plan} onChange={(event) => setPlan(event.target.value)}>
                  <option>$20/month</option>
                  <option>Complimentary</option>
                  <option>Free</option>
                </select>
              </label>
              <Button type="button" variant="outline" onClick={() => ask("Change the plan label? No card data is saved.", async () => {
                await api(`/api/admin/accounts/${accountId}/plan`, { method: "POST", body: JSON.stringify({ planLabel: plan }) });
                setInfo("Plan updated.");
                reload();
              })}>Change plan</Button>
              <Button type="button" variant="outline" onClick={() => void api<{ message: string }>(`/api/admin/accounts/${accountId}/stripe-portal`, { method: "POST" }).then((result) => setStripeNote(result.message))}>Open in Stripe</Button>
              {stripeNote ? <p className="text-sm text-muted">{stripeNote}</p> : null}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" disabled={stripeOff} onClick={() => ask("Cancel this Stripe subscription at period end?", async () => {
                    await api(`/api/admin/accounts/${accountId}/stripe`, { method: "POST", body: JSON.stringify({ action: "cancel" }) });
                    setInfo("Stripe subscription will cancel at period end.");
                    reload();
                  })}>Cancel at period end</Button>
                  <Button type="button" variant="outline" disabled={stripeOff} onClick={() => ask("Resume this Stripe subscription?", async () => {
                    await api(`/api/admin/accounts/${accountId}/stripe`, { method: "POST", body: JSON.stringify({ action: "resume" }) });
                    setInfo("Stripe subscription resumed.");
                    reload();
                  })}>Resume</Button>
                </div>
              </div>
            </section>
            <section className="rounded-2xl border border-line bg-card p-4">
              <h2 className="font-display text-2xl">Security</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => ask("Sign this person out of every session?", async () => {
                  await api(`/api/admin/accounts/${accountId}/sign-out`, { method: "POST" });
                  setInfo("Sessions cleared.");
                  reload();
                })}>Force sign-out</Button>
                <Button type="button" variant="outline" onClick={() => ask("Create a one-time password reset link? No email is sent.", async () => {
                  const result = await api<{ url: string }>(`/api/admin/accounts/${accountId}/reset-link`, { method: "POST" });
                  setResetUrl(result.url);
                  setInfo("Reset link created. It works once.");
                  reload();
                })}>Password reset link</Button>
              </div>
              {resetUrl ? <p className="mt-3 break-all text-sm">{resetUrl}</p> : null}
            </section>
            <section className="rounded-2xl border border-line bg-card p-4">
              <h2 className="font-display text-2xl">Recent activity</h2>
              <p className="mt-2 text-sm text-muted">Last sign-in: {data.lastSignInAt ? formatDate(data.lastSignInAt.slice(0, 10)) : "Not yet"}</p>
              <ul className="mt-3 space-y-2 text-sm">
                {data.audit.length ? data.audit.map((item) => (
                  <li key={item.id} className="rounded-lg bg-paper px-3 py-2">
                    {item.action} · {item.actor_email ?? "Owner"} · {item.created_at.slice(0, 16).replace("T", " ")}
                    {item.note ? ` · ${item.note}` : ""}
                    {item.old_value || item.new_value ? <span className="mt-1 block text-xs text-muted">{item.old_value || "—"} → {item.new_value || "—"}</span> : null}
                  </li>
                )) : <li className="text-muted">No admin actions for this account yet.</li>}
              </ul>
            </section>
          </div>
        )}
        {confirm ? (
          <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 px-4">
            <div className="w-full max-w-sm rounded-2xl bg-card p-5">
              <h2 className="font-display text-2xl">Confirm</h2>
              <p className="mt-2 text-sm">{confirm.title}</p>
              <div className="mt-4 flex gap-2">
                <Button type="button" onClick={() => {
                  const run = confirm.run;
                  setConfirm(null);
                  void run().catch((caught) => setError(caught instanceof ApiError ? caught.message : "That change could not be saved."));
                }}>Confirm</Button>
                <Button type="button" variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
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
