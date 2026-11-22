import { useEffect, useState } from "react";
import { Link } from "react-router";
import { STATUSES } from "../../domain/book";
import { useAuth } from "../auth";
import { draftFromPolicy, draftPayload, emptyDraft, PolicyForm, type PolicyDraft } from "../components/PolicyForm";
import { PolicyTable } from "../components/PolicyTable";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";
import type { Policy } from "../types";

const copy = {
  book: {
    title: "Book of business",
    detail: "Search, filter, and keep every policy you service. Another agent's book never shows up here.",
  },
  "at-risk": {
    title: "At risk",
    detail: "Initial premium failed, lapsed, and active policies flagged as a potential lapse.",
  },
  pending: {
    title: "Pending issuance",
    detail: "Only policies the carrier has not issued yet.",
  },
} as const;

export function BookPage({ view }: { view: keyof typeof copy }) {
  const { agent, config } = useAuth();
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("client_name");
  const [dir, setDir] = useState("asc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Policy | "new" | null>(null);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState<Policy | null>(null);

  async function load() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ view, q: query, status, sort, dir });
    try {
      const result = await api<{ policies: Policy[] }>(`/api/policies?${params}`);
      setPolicies(result.policies);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not load policies.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // Reload when the filters change. The search box submits on Enter and the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, status, sort, dir]);

  async function save(draft: PolicyDraft) {
    setPending(true);
    setError("");
    try {
      const payload = draftPayload(draft);
      if (editing && editing !== "new") {
        await api(`/api/policies/${editing.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      } else {
        await api("/api/policies", { method: "POST", body: JSON.stringify(payload) });
      }
      setEditing(null);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save the policy.");
    } finally {
      setPending(false);
    }
  }

  async function remove(policy: Policy) {
    setPending(true);
    try {
      await api(`/api/policies/${policy.id}`, { method: "DELETE" });
      setConfirming(null);
      setEditing(null);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not remove the policy.");
    } finally {
      setPending(false);
    }
  }

  async function seed() {
    setPending(true);
    try {
      await api("/api/dev/seed-book", { method: "POST" });
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not load demo policies.");
    } finally {
      setPending(false);
    }
  }

  function onSort(column: string) {
    if (sort === column) setDir(dir === "asc" ? "desc" : "asc");
    else {
      setSort(column);
      setDir("asc");
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl">{copy[view].title}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">{copy[view].detail}</p>
        </div>
        {view === "book" ? (
          <div className="flex gap-2">
            <Button variant="outline" asChild>
              <Link to="/import">Import CSV</Link>
            </Button>
            <Button onClick={() => setEditing("new")}>Add policy</Button>
          </div>
        ) : null}
      </header>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          void load();
        }}
      >
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, phone, carrier, policy #, product, notes" />
        {view === "book" ? (
          <select className="h-10 rounded-lg border border-line bg-card px-3 text-sm" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        ) : null}
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {error ? <Notice>{error}</Notice> : null}
      {loading ? <p className="text-sm text-muted">Loading policies...</p> : null}
      {!loading && policies.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-card px-6 py-12 text-center">
          <p className="font-display text-2xl">Nothing in this list</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Add a policy, import a carrier report, or load the fictional demo book.
          </p>
          {config?.seedEnabled && view === "book" ? (
            <Button className="mt-4" variant="outline" onClick={() => void seed()} disabled={pending}>
              Load demo book
            </Button>
          ) : null}
        </div>
      ) : null}
      {policies.length > 0 ? <PolicyTable policies={policies} sort={sort} dir={dir} onSort={onSort} onEdit={setEditing} /> : null}

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogTitle>{editing === "new" ? "Add policy" : "Edit policy"}</DialogTitle>
          <DialogDescription>Duplicates match on carrier, policy #, and writing agent inside your book only.</DialogDescription>
          <div className="mt-4">
            <PolicyForm
              key={editing === "new" ? "new" : editing?.id}
              initial={editing && editing !== "new" ? draftFromPolicy(editing) : emptyDraft(agent?.name ?? "")}
              optedOut={editing && editing !== "new" ? editing.smsOptedOut : false}
              pending={pending}
              onSubmit={save}
            />
            {editing && editing !== "new" ? (
              <Button className="mt-3" variant="danger" type="button" onClick={() => setConfirming(editing)}>
                Delete policy
              </Button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <DialogContent>
          <DialogTitle>Remove this policy?</DialogTitle>
          <DialogDescription>Message history for {confirming?.clientName} will be removed from your book too.</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirming(null)}>
              Keep it
            </Button>
            <Button variant="danger" disabled={pending} onClick={() => confirming && void remove(confirming)}>
              Remove policy
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
