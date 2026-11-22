import { useEffect, useState } from "react";
import { OPT_OUT_LINE } from "../../domain/messaging";
import { formatDate } from "../../domain/values";
import { Notice } from "../components/Shell";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import { Textarea } from "../components/ui/textarea";
import { ApiError, api } from "../lib/api";
import { cn } from "../lib/cn";
import type { Message, Policy } from "../types";

export function FollowUpsPage() {
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [tone, setTone] = useState<"friendly" | "firm">("friendly");
  const [draft, setDraft] = useState<Message | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    const result = await api<{ policies: Policy[] }>("/api/policies?view=at-risk&sort=grace_end&dir=asc");
    setPolicies(result.policies);
    setSelectedId((current) => current || result.policies[0]?.id || "");
  }

  useEffect(() => {
    load()
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load follow-ups."))
      .finally(() => setLoading(false));
  }, []);

  const policy = policies.find((item) => item.id === selectedId) ?? null;

  async function generate() {
    if (!policy) return;
    setPending(true);
    setError("");
    setInfo("");
    try {
      const result = await api<{ message: Message }>("/api/messages/draft", {
        method: "POST",
        body: JSON.stringify({ policyId: policy.id, tone }),
      });
      setDraft(result.message);
      setBody(result.message.body);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not draft a text.");
    } finally {
      setPending(false);
    }
  }

  async function setConsent(consent: boolean) {
    if (!policy) return;
    setPending(true);
    setError("");
    try {
      const result = await api<{ policy: Policy }>(`/api/policies/${policy.id}`, {
        method: "PATCH",
        body: JSON.stringify({ ...policy, smsConsent: consent }),
      });
      setPolicies((current) => current.map((item) => (item.id === result.policy.id ? result.policy : item)));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not record consent.");
    } finally {
      setPending(false);
    }
  }

  async function approve() {
    if (!draft) return;
    setPending(true);
    setError("");
    setInfo("");
    try {
      const result = await api<{ message: Message }>(`/api/messages/${draft.id}/approve-send`, {
        method: "POST",
        body: JSON.stringify({ body }),
      });
      setDraft(result.message);
      setInfo("Sent. The message is in the log.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The text was not sent.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-4xl">Follow-up texts</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Drafts can come from a template or an AI model. Each text ends with "{OPT_OUT_LINE}". Nothing goes out until you approve that specific message.
        </p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {info ? <Notice tone="ok">{info}</Notice> : null}
      {loading ? <p className="text-sm text-muted">Loading clients at risk...</p> : null}
      {!loading && policies.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-card px-6 py-12 text-center text-sm text-muted">
          No one is at risk, so there is nobody to text.
        </div>
      ) : null}
      {policies.length > 0 ? (
        <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
          <div className="space-y-2">
            {policies.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedId(item.id);
                  setDraft(null);
                  setBody("");
                  setInfo("");
                }}
                className={cn(
                  "w-full rounded-xl border px-3 py-3 text-left",
                  item.id === selectedId ? "border-teal bg-card" : "border-line bg-card/60",
                )}
              >
                <span className="block font-medium">{item.clientName}</span>
                <span className="mt-1 block text-xs text-muted">
                  {item.carrier} · grace {formatDate(item.graceEnd) || "not set"}
                </span>
              </button>
            ))}
          </div>
          {policy ? (
            <section className="space-y-4 rounded-2xl border border-line bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-2xl">{policy.clientName}</h2>
                  <p className="text-sm text-muted">
                    {policy.phone || "No phone"} · {policy.carrier} {policy.policyNumber}
                  </p>
                </div>
                <Badge tone={policy.status}>{policy.status}</Badge>
              </div>
              <div className="flex gap-2">
                {(["friendly", "firm"] as const).map((item) => (
                  <Button key={item} type="button" variant={tone === item ? "ink" : "outline"} onClick={() => setTone(item)}>
                    {item === "friendly" ? "Friendly" : "Firm"}
                  </Button>
                ))}
                <Button type="button" onClick={() => void generate()} disabled={pending}>
                  {pending ? "Working..." : "Generate draft"}
                </Button>
              </div>
              {draft ? (
                <>
                  <p className="text-xs uppercase tracking-wide text-muted">
                    {draft.source === "llm" ? "AI draft" : "Template"} · edit before you approve
                  </p>
                  <Textarea value={body} onChange={(event) => setBody(event.target.value)} className="min-h-40" />
                  <p className="text-xs text-muted">{body.length} characters</p>
                </>
              ) : (
                <p className="text-sm text-muted">Generate a draft, read it, and change anything that should not go to the client.</p>
              )}
              {policy.smsOptedOut ? (
                <Notice>This client texted STOP. Future texts are blocked.</Notice>
              ) : (
                <label className="flex items-start gap-3 text-sm">
                  <Checkbox checked={policy.smsConsent} disabled={pending} onCheckedChange={(value) => void setConsent(value === true)} />
                  <span>I have the client's OK to text this phone about the policy.</span>
                </label>
              )}
              <Button type="button" disabled={!draft || pending || policy.smsOptedOut} onClick={() => void approve()}>
                Approve and send
              </Button>
              <p className="text-xs text-muted">
                Sending stays off until Twilio is connected. Approving one draft never sends the others.
              </p>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
