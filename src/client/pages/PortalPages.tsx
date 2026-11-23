import { Link, useOutletContext } from "react-router";
import { TrackerPage } from "./TrackerPage";

export function TrackerRoute() {
  const context = useOutletContext<{ openKpi?: (day: string) => void } | null>();
  return <TrackerPage onKpi={(day) => context?.openKpi?.(day)} />;
}

export function RetentionPage() {
  const links = [
    ["/at-risk", "At risk"],
    ["/pending", "Pending issuance"],
    ["/follow-ups", "Follow-up texts"],
    ["/messages", "Messages"],
    ["/documents", "Documents and surrender helper"],
    ["/alerts", "Daily lapse alerts"],
  ];
  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl">Retention</h1>
      <p className="text-sm text-muted">Alerts, follow-ups, and the surrender helper stay here.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {links.map(([to, label]) => (
          <Link key={to} to={to} className="rounded-2xl border border-line bg-card p-4 font-medium">{label}</Link>
        ))}
      </div>
    </div>
  );
}

export function SoonPage({ title, text }: { title: string; text: string }) {
  return (
    <div className="space-y-2">
      <h1 className="font-display text-4xl">{title}</h1>
      <p className="max-w-xl text-sm text-muted">{text}</p>
    </div>
  );
}
