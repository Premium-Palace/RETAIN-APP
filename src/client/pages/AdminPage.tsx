import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";
import { formatDate } from "../../domain/values";

type DirectoryUser = {
  id: string;
  name: string;
  email: string;
  teamName: string | null;
  teamRole: string | null;
  subscriptionStatus: string;
  access: boolean;
  comp: { active: boolean; note: string; expiresAt: string | null } | null;
};

type AuditItem = {
  id: string;
  action: string;
  note: string;
  created_at: string;
  actor_email?: string;
  target_email?: string;
};

type Directory = { users: DirectoryUser[]; audit: AuditItem[] };

const actionLabel: Record<string, string> = {
  grant: "Granted complimentary access",
  revoke: "Revoked complimentary access",
  make_manager: "Made a team manager",
};

export function AdminPage() {
  const { agent } = useAuth();
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [pending, setPending] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { note: string; expiresAt: string }>>({});

  async function load() {
    setDirectory(await api<Directory>("/api/admin/users"));
  }

  useEffect(() => {
    if (!agent?.platformOwner) return;
    load().catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load the directory."));
  }, [agent?.platformOwner]);

  if (!agent?.platformOwner) return <Notice>Only the platform owner can open this page.</Notice>;

  async function grant(userId: string) {
    const draft = drafts[userId] ?? { note: "", expiresAt: "" };
    setPending(userId);
    setError("");
    setInfo("");
    try {
      setDirectory(
        await api<Directory>("/api/admin/comp", {
          method: "POST",
          body: JSON.stringify({ agentId: userId, note: draft.note, expiresAt: draft.expiresAt || null }),
        }),
      );
      setInfo("Complimentary access saved.");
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
      setDirectory(await api<Directory>(`/api/admin/comp/${userId}/revoke`, { method: "POST" }));
      setInfo("Complimentary access revoked. Their book was not deleted.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not revoke access.");
    } finally {
      setPending("");
    }
  }

  async function promote(userId: string) {
    setPending(userId);
    setError("");
    setInfo("");
    try {
      setDirectory(await api<Directory>(`/api/admin/promote/${userId}`, { method: "POST" }));
      setInfo("They are a manager now. People they invite still need their own subscription.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not update that role.");
    } finally {
      setPending("");
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs uppercase tracking-[0.18em] text-muted">Platform owner</p>
        <h1 className="mt-2 font-display text-4xl">Admin</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Grant complimentary access without Stripe. Revoking it, or letting it expire, puts that person back on the $20 monthly seat. Their book stays. A comped manager can invite people, and those people still need their own subscription unless you comp them too.
        </p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {info ? <Notice tone="ok">{info}</Notice> : null}
      <div className="overflow-x-auto rounded-2xl border border-line bg-card">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Person</th>
              <th className="px-4 py-3 font-medium">Team</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Subscription</th>
              <th className="px-4 py-3 font-medium">Complimentary</th>
            </tr>
          </thead>
          <tbody>
            {directory?.users.map((user) => {
              const draft = drafts[user.id] ?? { note: "", expiresAt: "" };
              return (
                <tr key={user.id} className="border-b border-line align-top last:border-0">
                  <td className="px-4 py-3">
                    <p className="font-medium">{user.name}</p>
                    <p className="text-muted">{user.email}</p>
                  </td>
                  <td className="px-4 py-3">{user.teamName ?? "No team"}</td>
                  <td className="px-4 py-3">{user.teamRole ?? "None"}</td>
                  <td className="px-4 py-3 capitalize">{user.subscriptionStatus}{user.access ? "" : ", locked"}</td>
                  <td className="px-4 py-3">
                    {user.comp?.active ? (
                      <div className="space-y-2">
                        <p className="inline-flex rounded-full border border-teal/40 bg-teal/10 px-2 py-0.5 text-xs font-medium text-teal-dark">
                          Complimentary access
                        </p>
                        {user.comp.note ? <p className="text-muted">{user.comp.note}</p> : null}
                        {user.comp.expiresAt ? <p className="text-muted">Through {formatDate(user.comp.expiresAt.slice(0, 10))}</p> : null}
                        <Button type="button" size="sm" variant="outline" disabled={pending === user.id} onClick={() => void revoke(user.id)}>
                          Revoke
                        </Button>
                      </div>
                    ) : (
                      <div className="grid gap-2">
                        <Input
                          aria-label={`Note for ${user.email}`}
                          placeholder="Optional note"
                          value={draft.note}
                          onChange={(event) => setDrafts({ ...drafts, [user.id]: { ...draft, note: event.target.value } })}
                        />
                        <Input
                          aria-label={`Expiry for ${user.email}`}
                          type="date"
                          value={draft.expiresAt}
                          onChange={(event) => setDrafts({ ...drafts, [user.id]: { ...draft, expiresAt: event.target.value } })}
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" disabled={pending === user.id} onClick={() => void grant(user.id)}>
                            Grant free access
                          </Button>
                          {user.teamRole === "agent" ? (
                            <Button type="button" size="sm" variant="outline" disabled={pending === user.id} onClick={() => void promote(user.id)}>
                              Make manager
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <section className="rounded-2xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Audit log</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {directory?.audit.length ? (
            directory.audit.map((item) => (
              <li key={item.id} className="rounded-lg bg-paper px-3 py-2">
                <p>{actionLabel[item.action] ?? item.action} for {item.target_email ?? "someone"}.</p>
                <p className="text-muted">
                  {item.actor_email ?? "Owner"} at {item.created_at.slice(0, 16).replace("T", " ")}
                  {item.note ? `. ${item.note}` : ""}
                </p>
              </li>
            ))
          ) : (
            <li className="text-muted">No grants or revokes yet.</li>
          )}
        </ul>
      </section>
    </div>
  );
}
