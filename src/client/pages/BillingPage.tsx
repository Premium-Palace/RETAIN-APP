import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { ApiError, api } from "../lib/api";
import { formatDate } from "../../domain/values";

type Billing = {
  status: string;
  trialEndsAt: string | null;
  access: boolean;
  customer: boolean;
  billingMode: "preview" | "stripe";
  stripe: "off" | "test" | "refused";
  priceLabel: string;
};

export function BillingPage() {
  const { agent, refresh } = useAuth();
  const [params] = useSearchParams();
  const [billing, setBilling] = useState<Billing | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function load() {
    const next = await api<Billing>("/api/billing");
    setBilling(next);
    await refresh();
  }

  useEffect(() => {
    load().catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load billing."));
  }, []);

  async function checkout() {
    setPending(true);
    setError("");
    try {
      const result = await api<{ url: string }>("/api/billing/checkout", { method: "POST" });
      window.location.href = result.url;
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Checkout could not start.");
      setPending(false);
    }
  }

  async function portal() {
    setPending(true);
    setError("");
    try {
      const result = await api<{ url: string }>("/api/billing/portal", { method: "POST" });
      window.location.href = result.url;
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The portal could not open.");
      setPending(false);
    }
  }

  async function preview() {
    setPending(true);
    setError("");
    try {
      await api("/api/billing/preview-activate", { method: "POST" });
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Preview billing failed.");
    } finally {
      setPending(false);
    }
  }

  const checkoutState = params.get("checkout");

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header>
        <p className="text-xs uppercase tracking-[0.18em] text-muted">Subscription</p>
        <h1 className="mt-2 font-display text-4xl">{billing?.priceLabel ?? "$20/month"}</h1>
        <p className="mt-2 text-sm text-muted">
          The book, import, follow-ups, and alerts stay locked until the subscription is active. Stripe runs in test mode only.
        </p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {checkoutState === "success" ? (
        <Notice tone="ok">Checkout returned. Refresh after the webhook updates the subscription.</Notice>
      ) : null}
      {checkoutState === "cancel" ? <Notice>Checkout was canceled. The book stays locked.</Notice> : null}
      <section className="rounded-2xl border border-line bg-card p-5">
        <p className="text-sm text-muted">Status</p>
        <p className="mt-1 font-display text-3xl capitalize">{billing?.status ?? agent?.subscriptionStatus}</p>
        {billing?.status === "trialing" && billing.trialEndsAt ? (
          <p className="mt-2 text-sm text-muted">Trial ends {formatDate(billing.trialEndsAt.slice(0, 10))}.</p>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-2">
          {billing?.stripe === "test" ? (
            <Button disabled={pending} onClick={() => void checkout()}>
              Subscribe in Stripe test mode
            </Button>
          ) : null}
          {billing?.customer ? (
            <Button variant="outline" disabled={pending} onClick={() => void portal()}>
              Customer Portal
            </Button>
          ) : null}
          {billing?.billingMode === "preview" ? (
            <Button variant="ink" disabled={pending || billing.access} onClick={() => void preview()}>
              {billing.access ? "Preview subscription is on" : "Activate preview subscription"}
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => void load()}>
            Refresh status
          </Button>
        </div>
        <div className="mt-5 space-y-2 text-sm text-muted">
          {billing?.billingMode === "preview" ? (
            <p>This local preview can unlock the app without a card. It does not create a Stripe charge. Add an sk_test key when you want real Checkout.</p>
          ) : null}
          {billing?.stripe === "off" ? <p>Stripe test keys are not set, so Checkout is off.</p> : null}
          {billing?.stripe === "refused" ? <p>A live Stripe key was found. Retain will not use it. Replace it with a test key.</p> : null}
          {billing?.stripe === "test" ? <p>Stripe test mode is connected. Use a test card such as 4242 4242 4242 4242.</p> : null}
        </div>
      </section>
    </div>
  );
}
