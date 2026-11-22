import { cn } from "../../lib/cn";

const tones: Record<string, string> = {
  Active: "bg-moss/10 text-moss",
  Reinstated: "bg-teal/10 text-teal-dark",
  Pending: "bg-ink/5 text-ink",
  "Pending issuance": "bg-teal/10 text-teal-dark",
  "Initial premium failed": "bg-copper/10 text-copper",
  "Lapse pending": "bg-copper/10 text-copper",
  Lapsed: "bg-danger/10 text-danger",
  Cancelled: "bg-ink/5 text-muted",
  "Not taken": "bg-ink/5 text-muted",
  Withdrawn: "bg-ink/5 text-muted",
  Closed: "bg-ink/5 text-muted",
  Declined: "bg-ink/5 text-muted",
};

export function Badge({ children, tone, className }: { children: React.ReactNode; tone?: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", tones[tone ?? ""] ?? "bg-ink/5 text-ink", className)}>
      {children}
    </span>
  );
}
