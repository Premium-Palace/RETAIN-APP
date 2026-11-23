import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { IN_FORCE_WARNING, surrenderDisclaimer } from "../../domain/surrender";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { ApiError, api } from "../lib/api";
import type { Policy } from "../types";

type Doc = { id: string; kind: string; filename: string; byte_size: number; created_at: string };
type SendRow = { id: string; kind: string; channel: string; status: string; to_address: string; created_at: string };
type LinkRow = { id: string; documentId: string; expiresAt: string; revokedAt: string | null; downloadedAt: string | null; status: string };
type Desk = {
  policy: {
    id: string;
    status: string;
    clientName: string;
    phone: string;
    priorCarrier: string;
    priorPolicyNumber: string;
    priorInsured: string;
    priorOwner: string;
    priorFaceAmount: string;
  };
  documents: Doc[];
  sends: SendRow[];
  links: LinkRow[];
};

export function DocumentsPage() {
  const { agent, config } = useAuth();
  const [params] = useSearchParams();
  const requested = params.get("policy") ?? "";
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [policyId, setPolicyId] = useState("");
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [preview, setPreview] = useState<{ text: string; warning: string | null } | null>(null);
  const [checks, setChecks] = useState({ issuedInForce: false, replacementForms: false, clientRequested: false });
  const [sendOpen, setSendOpen] = useState<null | { kind: "packet" | "surrender"; documentId?: string }>(null);
  const [channel, setChannel] = useState<"email" | "text" | "link">("link");
  const [to, setTo] = useState("");
  const [body, setBody] = useState("");
  const [linkResult, setLinkResult] = useState("");

  useEffect(() => {
    api<{ policies: Policy[] }>("/api/policies")
      .then((result) => {
        setPolicies(result.policies);
        setPolicyId((current) => {
          if (requested && result.policies.some((item) => item.id === requested)) return requested;
          if (current && result.policies.some((item) => item.id === current)) return current;
          return result.policies[0]?.id ?? "";
        });
      })
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load the book."));
  }, [requested]);

  async function load(id = policyId) {
    if (!id) return;
    const next = await api<Desk>(`/api/documents?policyId=${encodeURIComponent(id)}`);
    setDesk(next);
    const guide = await api<{ text: string; warning: string | null }>(`/api/documents/preview?policyId=${encodeURIComponent(id)}`);
    setPreview(guide);
  }

  useEffect(() => {
    if (policyId) void load(policyId).catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load documents."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policyId]);

  async function savePrior(event: React.FormEvent) {
    event.preventDefault();
    if (!desk) return;
    setError("");
    await api("/api/documents/prior", { method: "PATCH", body: JSON.stringify({ policyId, ...desk.policy }) });
    setInfo("Prior coverage saved.");
    await load();
  }

  async function upload(kind: "packets" | "forms", file: File) {
    setError("");
    const form = new FormData();
    form.set("policyId", policyId);
    form.set("file", file);
    const response = await fetch(`/api/documents/${kind}`, { method: "POST", body: form, credentials: "same-origin" });
    if (!response.ok) {
      const data = (await response.json()) as { error?: string };
      throw new Error(data.error || "Upload failed.");
    }
    setInfo(kind === "packets" ? "Policy packet uploaded." : "Surrender form uploaded.");
    await load();
  }

  async function send() {
    if (!sendOpen || !desk) return;
    setError("");
    const result = await api<{ status: string; url: string; message: string }>("/api/documents/send", {
      method: "POST",
      body: JSON.stringify({
        policyId,
        documentId: sendOpen.documentId,
        formId: desk.documents.find((item) => item.kind === "surrender_form")?.id,
        kind: sendOpen.kind,
        channel,
        to,
        body,
        firstName: desk.policy.clientName.split(" ")[0],
        priorCarrier: desk.policy.priorCarrier,
        ...checks,
      }),
    });
    setLinkResult(result.url);
    setInfo(result.status === "sent" ? "Sent." : result.status === "unconfigured" ? "Email/text sending isn't set up yet. Copy the link to send it yourself." : `Status: ${result.status}`);
    await load();
  }

  const inForce = desk ? ["active", "in force", "reinstated"].includes(desk.policy.status.toLowerCase()) : true;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">Client documents</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Upload a life insurance policy packet, or prepare a surrender guide for the client's prior carrier. Links expire in 14 days.
        </p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {info ? <Notice tone="ok">{info}</Notice> : null}
      <label className="block text-sm">
        Policy
        <select className="mt-1 h-10 w-full max-w-xl rounded-lg border border-line bg-card px-3" value={policyId} onChange={(event) => setPolicyId(event.target.value)}>
          {policies.map((policy) => (
            <option key={policy.id} value={policy.id}>{policy.clientName} · {policy.carrier} · {policy.policyNumber} · {policy.status}</option>
          ))}
        </select>
      </label>
      {desk ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="space-y-3 rounded-2xl border border-line bg-card p-4">
            <h2 className="font-display text-2xl">Policy packets</h2>
            <input aria-label="Upload policy packet" type="file" accept="application/pdf" onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload("packets", file).catch((caught) => setError(caught instanceof Error ? caught.message : "Upload failed."));
            }} />
            <ul className="space-y-2 text-sm">
              {desk.documents.filter((item) => item.kind === "packet").map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2">
                  <span>{item.filename}</span>
                  <Button type="button" size="sm" onClick={() => { setSendOpen({ kind: "packet", documentId: item.id }); setBody(""); setLinkResult(""); }}>Send</Button>
                </li>
              ))}
            </ul>
          </section>
          <section className="space-y-3 rounded-2xl border border-line bg-card p-4">
            <h2 className="font-display text-2xl">Prior coverage</h2>
            <p className="text-sm text-muted">This is the policy being replaced, not the one you wrote.</p>
            <form className="grid gap-2" onSubmit={(event) => void savePrior(event).catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not save prior coverage."))}>
              <Field label="Prior carrier"><Input value={desk.policy.priorCarrier} onChange={(event) => setDesk({ ...desk, policy: { ...desk.policy, priorCarrier: event.target.value } })} /></Field>
              <Field label="Prior policy number"><Input value={desk.policy.priorPolicyNumber} onChange={(event) => setDesk({ ...desk, policy: { ...desk.policy, priorPolicyNumber: event.target.value } })} /></Field>
              <Field label="Insured"><Input value={desk.policy.priorInsured} onChange={(event) => setDesk({ ...desk, policy: { ...desk.policy, priorInsured: event.target.value } })} /></Field>
              <Field label="Owner"><Input value={desk.policy.priorOwner} onChange={(event) => setDesk({ ...desk, policy: { ...desk.policy, priorOwner: event.target.value } })} /></Field>
              <Field label="Face amount"><Input value={desk.policy.priorFaceAmount} onChange={(event) => setDesk({ ...desk, policy: { ...desk.policy, priorFaceAmount: event.target.value } })} /></Field>
              <Button type="submit" variant="outline">Save prior coverage</Button>
            </form>
            <input aria-label="Upload surrender form" type="file" accept="application/pdf" onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload("forms", file).catch((caught) => setError(caught instanceof Error ? caught.message : "Upload failed."));
            }} />
            <ul className="space-y-1 text-sm">
              {desk.documents.filter((item) => item.kind === "surrender_form").map((item) => (
                <li key={item.id}>{item.filename}</li>
              ))}
            </ul>
          </section>
          <section className="space-y-3 rounded-2xl border border-line bg-card p-4 lg:col-span-2">
            <h2 className="font-display text-2xl">Surrender guide</h2>
            {!inForce ? <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{IN_FORCE_WARNING}</p> : null}
            <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-paper p-3 text-sm">{preview?.text}</pre>
            <p className="text-sm">{surrenderDisclaimer(desk.policy.priorCarrier || "the prior carrier")}</p>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checks.issuedInForce} onChange={(event) => setChecks({ ...checks, issuedInForce: event.target.checked })} /> The new life insurance policy is issued and in force, not only applied for.</label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checks.replacementForms} onChange={(event) => setChecks({ ...checks, replacementForms: event.target.checked })} /> Required replacement notices and forms were completed for this state.</label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checks.clientRequested} onChange={(event) => setChecks({ ...checks, clientRequested: event.target.checked })} /> The client asked to cancel the prior policy.</label>
            <Button type="button" onClick={() => { setSendOpen({ kind: "surrender" }); setBody(""); setLinkResult(""); }}>Send surrender guide</Button>
          </section>
          <section className="rounded-2xl border border-line bg-card p-4 lg:col-span-2">
            <h2 className="font-display text-2xl">Delivery log</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {desk.sends.map((item) => <li key={item.id}>{item.created_at.slice(0, 16).replace("T", " ")} · {item.kind} · {item.channel} · {item.status} · {item.to_address}</li>)}
              {desk.links.map((item) => <li key={item.id}>Link {item.status} · expires {item.expiresAt.slice(0, 10)} · {item.downloadedAt ? "downloaded" : "not opened"} <button type="button" className="underline" onClick={() => void revoke(item.id)}>Revoke</button></li>)}
            </ul>
          </section>
        </div>
      ) : null}
      <Dialog open={Boolean(sendOpen)} onOpenChange={(open) => { if (!open) setSendOpen(null); }}>
        <DialogContent>
          <DialogTitle>{sendOpen?.kind === "surrender" ? "Send surrender guide" : "Send policy packet"}</DialogTitle>
          <div className="mt-4 grid gap-3">
            <select aria-label="Channel" className="h-10 rounded-lg border border-line bg-card px-3" value={channel} onChange={(event) => setChannel(event.target.value as "email" | "text" | "link")}>
              <option value="link">Copy link</option>
              <option value="email">Email</option>
              <option value="text">Text</option>
            </select>
            {channel !== "link" ? <Input aria-label="Send to" placeholder={channel === "email" ? "Client email" : "Client phone"} value={to} onChange={(event) => setTo(event.target.value)} /> : null}
            <textarea aria-label="Message" className="min-h-32 rounded-lg border border-line bg-card p-3 text-sm" placeholder={`Life insurance note from ${agent?.brand.agencyLabel ?? "your agency"}`} value={body} onChange={(event) => setBody(event.target.value)} />
            {channel === "email" && !config?.emailConfigured ? <p className="text-sm">Email/text sending isn't set up yet. Use Copy link.</p> : null}
            {channel === "text" && !agent?.twilioReady ? <p className="text-sm">Email/text sending isn't set up yet. Use Copy link.</p> : null}
            <p className="text-xs text-muted">Texts include Reply STOP to opt out.</p>
            {linkResult ? <p className="break-all text-sm">{linkResult}</p> : null}
            <div className="flex gap-2">
              <Button type="button" onClick={() => void send().catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not send."))}>Send</Button>
              {linkResult ? <Button type="button" variant="outline" onClick={() => void navigator.clipboard.writeText(linkResult)}>Copy link</Button> : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );

  async function revoke(linkId: string) {
    await api(`/api/documents/${linkId}/revoke`, { method: "POST" });
    setInfo("Link revoked.");
    await load();
  }
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid gap-1 text-sm"><Label>{label}</Label>{children}</label>;
}
