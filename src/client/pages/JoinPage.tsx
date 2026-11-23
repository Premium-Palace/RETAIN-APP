import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import type { PublicBrand } from "../../domain/brand";
import { useAuth } from "../auth";
import { FullPage, Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { brandStyle, useDocumentBrand } from "../lib/brand";
import { ApiError, api } from "../lib/api";
import type { Agent } from "../types";

type Preview = {
  label: string;
  role: string;
  teamName: string;
  appName: string;
  brand: PublicBrand;
  status: string;
};

export function JoinPage() {
  const { token = "" } = useParams();
  const { agent, loading, setAgent } = useAuth();
  const navigate = useNavigate();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [missing, setMissing] = useState("");
  const [form, setForm] = useState({ name: "", email: "", password: "", phone: "", agencyName: "" });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  useDocumentBrand(preview?.brand ?? null);

  useEffect(() => {
    api<Preview>(`/api/join/${encodeURIComponent(token)}`)
      .then(setPreview)
      .catch((caught) => setMissing(caught instanceof ApiError ? caught.message : "That invite was not found."));
  }, [token]);

  async function signup(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const result = await api<{ agent: Agent }>(`/api/join/${encodeURIComponent(token)}`, { method: "POST", body: JSON.stringify(form) });
      setAgent(result.agent);
      navigate(result.agent.access ? "/" : "/billing");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not join.");
    } finally {
      setPending(false);
    }
  }

  async function accept() {
    setPending(true);
    setError("");
    try {
      const result = await api<{ agent: Agent }>(`/api/join/${encodeURIComponent(token)}/accept`, { method: "POST" });
      setAgent(result.agent);
      navigate(result.agent.access ? "/" : "/billing");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not join.");
    } finally {
      setPending(false);
    }
  }

  if (missing) return <FullPage label={missing} />;
  if (!preview || loading) return <FullPage label="Opening..." />;
  const brand = preview.brand;

  return (
    <div className="grid min-h-screen lg:grid-cols-2" style={brandStyle(brand)}>
      <section className="px-6 py-10 text-[#f5f5f5] lg:px-12 lg:py-16" style={{ background: brand.primaryColor }}>
        <div className="flex items-center gap-3">
          {brand.logoUrl ? <img src={brand.logoUrl} alt="" className="h-12 w-12 rounded-full bg-paper object-cover" /> : null}
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#f5f5f5]/60">{brand.agencyLabel}</p>
            <p className="font-display text-3xl leading-none">{brand.appName}</p>
          </div>
        </div>
        <h1 className="mt-8 max-w-md font-display text-5xl leading-tight">You've been invited to join {preview.teamName} on {preview.appName}</h1>
        <p className="mt-4 max-w-md text-[#f5f5f5]/75">Invite: {preview.label}. You will join as {preview.role === "manager" ? "a manager" : "an agent"}.</p>
      </section>
      <section className="flex items-center px-6 py-10">
        <div className="mx-auto w-full max-w-md">
          {preview.status !== "active" ? <Notice>This invite is {preview.status}.</Notice> : null}
          {error ? <div className="mb-4"><Notice>{error}</Notice></div> : null}
          {agent ? (
            <div className="grid gap-4">
              <p className="text-sm">Signed in as {agent.email}. Accepting moves you into this organization.</p>
              <Button type="button" disabled={pending || preview.status !== "active"} onClick={() => void accept()}>{pending ? "Joining..." : "Accept invite"}</Button>
            </div>
          ) : (
            <form className="grid gap-4" onSubmit={(event) => void signup(event)}>
              <Field id="name" label="Your name"><Input id="name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></Field>
              <Field id="email" label="Email"><Input id="email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></Field>
              <Field id="password" label="Password"><Input id="password" type="password" minLength={10} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required /></Field>
              <Field id="phone" label="Callback number"><Input id="phone" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field>
              <Field id="agency" label="Agency"><Input id="agency" value={form.agencyName} onChange={(event) => setForm({ ...form, agencyName: event.target.value })} /></Field>
              <Button type="submit" disabled={pending || preview.status !== "active"}>{pending ? "Joining..." : "Create account and join"}</Button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return <label className="grid gap-1 text-sm" htmlFor={id}><Label htmlFor={id}>{label}</Label>{children}</label>;
}
