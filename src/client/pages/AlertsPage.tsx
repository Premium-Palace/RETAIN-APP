import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { Notice } from "../components/Shell";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { ApiError, api } from "../lib/api";
import type { AlertItem } from "../types";

export function AlertsPage() {
  const { config } = useAuth();
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);

  async function load() {
    const result = await api<{ alerts: AlertItem[] }>("/api/alerts");
    setAlerts(result.alerts);
  }

  useEffect(() => {
    load()
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Could not load alerts."))
      .finally(() => setLoading(false));
  }, []);

  async function run() {
    setPending(true);
    setError("");
    setInfo("");
    try {
      const result = await api<{ ran: number }>("/api/dev/run-alerts", { method: "POST" });
      setInfo(result.ran === 0 ? "No newly at-risk policies this morning." : `Prepared ${result.ran} summary.`);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The morning check failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl">Morning alerts</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            A scheduled job each morning flags active policies with a past-due paid-to date or a grace period inside the warning window, then emails you only the new ones.
            {config?.emailConfigured ? " Email is connected." : " Without an email key, the summary stays here."}
          </p>
        </div>
        {config?.seedEnabled ? (
          <Button variant="outline" disabled={pending} onClick={() => void run()}>
            {pending ? "Checking..." : "Run morning check now"}
          </Button>
        ) : null}
      </header>
      {error ? <Notice>{error}</Notice> : null}
      {info ? <Notice tone="ok">{info}</Notice> : null}
      {loading ? <p className="text-sm text-muted">Loading alerts...</p> : null}
      {!loading && alerts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-card px-6 py-12 text-center text-sm text-muted">
          No summaries yet. The first new flags will land here.
        </div>
      ) : null}
      <div className="space-y-3">
        {alerts.map((alert) => (
          <article key={alert.id} className="rounded-2xl border border-line bg-card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-medium">{alert.subject}</h2>
              <Badge tone={alert.status === "sent" ? "Active" : "Pending"}>{alert.status}</Badge>
            </div>
            <pre className="mt-3 whitespace-pre-wrap font-sans text-sm text-muted">{alert.body}</pre>
          </article>
        ))}
      </div>
    </div>
  );
}
