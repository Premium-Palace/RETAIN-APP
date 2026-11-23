import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { defaultBrand, type PublicBrand } from "../../domain/brand";
import { useAuth } from "../auth";
import { FullPage, Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { brandStyle, useDocumentBrand } from "../lib/brand";
import { ApiError, api } from "../lib/api";
import type { Agent } from "../types";

export function LoginPage({ brand = defaultBrand() }: { brand?: PublicBrand }) {
  const { agent, config, loading, setAgent } = useAuth();
  useDocumentBrand(brand);
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  if (!loading && agent) return <Navigate to={agent.access ? "/" : "/billing"} replace />;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const result = await api<{ agent: Agent }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setAgent(result.agent);
      navigate(result.agent.access ? "/" : "/billing");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Sign-in failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthFrame
      brand={brand}
      title="Sign in"
      footer={
        <>
          New here? <Link to="/signup">Create an account</Link>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={submit}>
        {error ? <Notice>{error}</Notice> : null}
        <Field id="email" label="Email">
          <Input id="email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </Field>
        <Field id="password" label="Password">
          <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Signing in..." : "Sign in"}
        </Button>
      </form>
      {config?.seedEnabled ? (
        <div className="mt-6 rounded-xl border border-line bg-paper p-4 text-sm text-muted">
          <p className="font-medium text-ink">Fictional demo accounts</p>
          <p className="mt-2">Book with an active preview subscription: casey.mora@northwind.example</p>
          <p>Locked until billing: jordan.pike@northwind.example</p>
          <p className="mt-2">Password for both: DemoPass123!</p>
        </div>
      ) : null}
    </AuthFrame>
  );
}

export function SignupPage() {
  const { agent, config, loading, setAgent } = useAuth();
  useDocumentBrand(defaultBrand());
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", password: "", phone: "", agencyName: "" });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  if (!loading && agent) return <Navigate to={agent.access ? "/" : "/billing"} replace />;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const result = await api<{ agent: Agent }>("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setAgent(result.agent);
      navigate(result.agent.access ? "/" : "/billing");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not create the account.");
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthFrame
      brand={defaultBrand()}
      title="Create your account"
      footer={
        <>
          Already have an account? <Link to="/login">Sign in</Link>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={submit}>
        {error ? <Notice>{error}</Notice> : null}
        <Field id="name" label="Your name">
          <Input id="name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
        </Field>
        <Field id="agency" label="Agency">
          <Input id="agency" value={form.agencyName} onChange={(event) => setForm({ ...form, agencyName: event.target.value })} />
        </Field>
        <Field id="phone" label="Callback number">
          <Input id="phone" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
        </Field>
        <p className="-mt-2 text-xs text-muted">This number is the one clients see in follow-up texts.</p>
        <Field id="email" label="Email">
          <Input id="email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required />
        </Field>
        <Field id="password" label="Password">
          <Input id="password" type="password" minLength={10} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required />
        </Field>
        <p className="-mt-2 text-xs text-muted">
          {config?.allowFreeTrial
            ? `Use at least 10 characters. New accounts get a ${config.freeTrialDays}-day trial.`
            : "Use at least 10 characters. The book stays locked until the $20 monthly subscription is active."}
        </p>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create account"}
        </Button>
      </form>
    </AuthFrame>
  );
}

export function TeamSignInPage() {
  const { slug = "" } = useParams();
  const [brand, setBrand] = useState<PublicBrand | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    api<{ brand: PublicBrand }>(`/api/brand/${encodeURIComponent(slug)}`)
      .then((result) => setBrand(result.brand))
      .catch(() => setMissing(true));
  }, [slug]);
  if (missing) return <FullPage label="That team sign-in was not found." />;
  if (!brand) return <FullPage label="Opening..." />;
  return <LoginPage brand={brand} />;
}

function AuthFrame({
  brand,
  title,
  children,
  footer,
}: {
  brand: PublicBrand;
  title: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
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
        <h1 className="mt-8 max-w-md font-display text-5xl leading-tight">Keep the policies you already wrote.</h1>
        <p className="mt-4 max-w-md text-[#f5f5f5]/75">
          A $20 monthly desk for each life insurance agent. See who is about to lapse, import carrier reports, and approve each follow-up text yourself.
        </p>
        {brand.supportEmail || brand.supportPhone ? (
          <p className="mt-6 text-sm text-[#f5f5f5]/70">{[brand.supportEmail, brand.supportPhone].filter(Boolean).join(" · ")}</p>
        ) : null}
        {brand.poweredBy ? <p className="mt-8 text-xs text-[#f5f5f5]/50">Powered by Retain</p> : null}
      </section>
      <section className="flex items-center px-6 py-10">
        <div className="mx-auto w-full max-w-md">
          <h2 className="font-display text-3xl">{title}</h2>
          <div className="mt-6">{children}</div>
          <p className="mt-6 text-sm text-muted [&_a]:font-medium [&_a]:text-teal-dark [&_a]:underline">{footer}</p>
        </div>
      </section>
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
