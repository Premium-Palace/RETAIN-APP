import { NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import {
  AlertTriangle,
  Bell,
  CreditCard,
  Hourglass,
  Inbox,
  LayoutDashboard,
  Library,
  LogOut,
  MessageSquare,
  Settings,
  Upload,
} from "lucide-react";
import { BRAND_AGENCY } from "../../domain/brand";
import { useAuth } from "../auth";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import { AssistantPanel } from "./AssistantPanel";

const links = [
  { to: "/", label: "Desk", icon: LayoutDashboard, end: true },
  { to: "/book", label: "Book", icon: Library },
  { to: "/at-risk", label: "At risk", icon: AlertTriangle },
  { to: "/pending", label: "Pending", icon: Hourglass },
  { to: "/follow-ups", label: "Follow-ups", icon: MessageSquare },
  { to: "/messages", label: "Messages", icon: Inbox },
  { to: "/import", label: "Import", icon: Upload },
  { to: "/alerts", label: "Alerts", icon: Bell },
];

export function Shell() {
  const { agent, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  if (loading) return <FullPage label="Opening Retain..." />;
  if (!agent) return <Navigate to="/login" replace />;
  const open = location.pathname === "/billing" || location.pathname === "/settings";
  if (!agent.access && !open) return <Navigate to="/billing" replace />;

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    navigate("/login");
    window.location.reload();
  }

  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className="hidden bg-ink text-paper md:flex md:flex-col">
        <Brand />
        <nav className="flex flex-1 flex-col gap-1 px-3">
          {links.map((link) => (
            <SideLink key={link.to} {...link} />
          ))}
        </nav>
        <div className="space-y-1 border-t border-white/10 p-3">
          <SideLink to="/billing" label="Billing" icon={CreditCard} />
          <SideLink to="/settings" label="Settings" icon={Settings} />
          <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-paper/70 hover:bg-white/5">
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur md:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <Brand compact />
            <button onClick={logout} className="text-sm text-muted">
              Sign out
            </button>
          </div>
          <nav className="flex gap-1 overflow-x-auto px-3 pb-3">
            {[...links, { to: "/billing", label: "Billing", icon: CreditCard }, { to: "/settings", label: "Settings", icon: Settings }].map(
              (link) => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  end={link.to === "/"}
                  className={({ isActive }) =>
                    cn(
                      "shrink-0 rounded-full px-3 py-1.5 text-sm",
                      isActive ? "bg-ink text-paper" : "bg-card text-ink border border-line",
                    )
                  }
                >
                  {link.label}
                </NavLink>
              ),
            )}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
          <Outlet />
        </main>
      </div>
      {agent.access ? <AssistantPanel /> : null}
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-3", compact ? "" : "px-5 py-6")}>
      <span className="grid h-9 w-9 place-items-center rounded-full border-4 border-teal bg-paper">
        <span className="h-2.5 w-2.5 rounded-full bg-ink" />
      </span>
      <span>
        <span className="block font-display text-xl leading-none text-inherit">Retain</span>
        <span className={cn("block whitespace-nowrap text-[11px] tracking-wide", compact ? "text-muted" : "text-paper/60")}>{BRAND_AGENCY}</span>
      </span>
    </div>
  );
}

function SideLink({ to, label, icon: Icon, end = false }: { to: string; label: string; icon: typeof Bell; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn("flex items-center gap-2 rounded-lg px-3 py-2 text-sm", isActive ? "bg-white/10 text-white" : "text-paper/70 hover:bg-white/5")
      }
    >
      <Icon className="h-4 w-4" />
      {label}
    </NavLink>
  );
}

export function FullPage({ label }: { label: string }) {
  return <div className="grid min-h-screen place-items-center text-sm text-muted">{label}</div>;
}

export function Notice({ children, tone = "error" }: { children: React.ReactNode; tone?: "error" | "ok" }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("rounded-lg border px-3 py-2 text-sm", tone === "error" ? "border-danger/30 bg-danger/5 text-danger" : "border-teal/30 bg-teal/5 text-teal-dark")}
    >
      {children}
    </div>
  );
}
