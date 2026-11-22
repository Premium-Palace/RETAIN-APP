import type { Kpis } from "../types";

export function KpiRow({ kpis }: { kpis: Kpis }) {
  const cards = [
    {
      label: "Book persistency",
      value: pct(kpis.persistency),
      detail: "In force divided by in force, lapsed, and lapse pending.",
    },
    {
      label: "Lapse rate",
      value: pct(kpis.lapseRate),
      detail: "Lapsed divided by in force and lapsed.",
    },
    {
      label: "At risk",
      value: String(kpis.atRisk),
      detail: "Initial premium failed, lapsed, and flagged active policies.",
      warn: kpis.atRisk > 0,
    },
    {
      label: "Saves",
      value: String(kpis.saves),
      detail: "Policies currently marked reinstated.",
    },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => (
        <article key={card.label} className="rounded-2xl border border-line bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted">{card.label}</p>
          <p className={card.warn ? "mt-2 font-display text-4xl text-copper" : "mt-2 font-display text-4xl text-ink"}>{card.value}</p>
          <p className="mt-2 text-xs leading-5 text-muted">{card.detail}</p>
        </article>
      ))}
    </div>
  );
}

function pct(value: number | null) {
  if (value == null) return "n/a";
  return `${Math.round(value * 100)}%`;
}
