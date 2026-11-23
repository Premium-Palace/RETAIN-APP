import { useEffect, useState } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import {
  AlertTriangle,
  Bell,
  Building2,
  ChevronDown,
  CreditCard,
  FileText,
  Hourglass,
  Inbox,
  LayoutDashboard,
  Library,
  LogOut,
  MessageSquare,
  Palette,
  Settings,
  Shield,
  Upload,
} from "lucide-react";
import { defaultBrand } from "../../domain/brand";
import { useAuth } from "../auth";
import { brandStyle, useDocumentBrand } from "../lib/brand";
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
  { to: "/documents", label: "Documents", icon: FileText },
  { to: "/import", label: "Import", icon: Upload },
  { to: "/carriers", label: "Carriers", icon: Building2 },
  { to: "/alerts", label: "Alerts", icon: Bell },
];

const adminLinks = [
  { to: "/admin/overview", label: "Overview" },
  { to: "/admin/accounts", label: "Accounts" },
  { to: "/admin/subscriptions", label: "Subscriptions" },
  { to: "/admin/access", label: "Free access" },
  { to: "/admin/managers", label: "Managers" },
  { to: "/admin/audit", label: "Audit log" },
  { to: "/admin/invites", label: "Invites" },
];

export function Shell() {
  const { agent, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const brand = agent?.brand ?? defaultBrand();
  const onAdmin = location.pathname.startsWith("/admin");
  const [adminOpen, setAdminOpen] = useState(onAdmin);
  useDocumentBrand(agent ? brand : null);
  useEffect(() => {
    if (onAdmin) setAdminOpen(true);
  }, [onAdmin]);
  if (loading) return <FullPage label="Opening..." />;
  if (!agent) return <Navigate to="/login" replace />;
  const open = location.pathname === "/billing" || location.pathname === "/settings" || (onAdmin && agent.platformOwner);
  if (!agent.access && !open) return <Navigate to="/billing" replace />;
  if (onAdmin && !agent.platformOwner) return <Navigate to="/" replace />;

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    navigate("/login");
    window.location.reload();
  }

  const nav = [...links, ...(agent.teamRole === "manager" ? [{ to: "/branding", label: "Branding", icon: Palette }] : [])];

  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]" style={brandStyle(brand)}>
      <aside className="hidden text-paper md:flex md:flex-col" style={{ background: brand.primaryColor }}>
        <Brand brand={brand} />
        <nav className="flex flex-1 flex-col gap-1 px-3">
          {nav.map((link) => (
            <SideLink key={link.to} {...link} />
          ))}
          {agent.platformOwner ? (
            <OwnerNav open={adminOpen} onToggle={() => setAdminOpen((value) => !value)} />
          ) : null}
        </nav>
        <div className="space-y-1 border-t border-white/10 p-3">
          <SideLink to="/billing" label="Billing" icon={CreditCard} />
          <SideLink to="/settings" label="Settings" icon={Settings} />
          <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-paper/70 hover:bg-white/5">
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
          <PoweredBy brand={brand} />
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur md:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <Brand brand={brand} compact />
            <button onClick={logout} className="text-sm text-muted">
              Sign out
            </button>
          </div>
          <nav className="flex gap-1 overflow-x-auto px-3 pb-2">
            {[...nav, { to: "/billing", label: "Billing", icon: CreditCard }, { to: "/settings", label: "Settings", icon: Settings }].map(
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
          {agent.platformOwner ? (
            <div className="border-t border-line px-3 py-2">
              <button
                type="button"
                className="flex w-full items-center justify-between rounded-full border border-line bg-card px-3 py-1.5 text-sm"
                aria-expanded={adminOpen}
                onClick={() => setAdminOpen((value) => !value)}
              >
                <span className="inline-flex items-center gap-2">
                  <Shield className="h-4 w-4" /> Admin
                </span>
                <ChevronDown className={cn("h-4 w-4 transition", adminOpen ? "rotate-180" : "")} />
              </button>
              {adminOpen ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {adminLinks.map((link) => (
                    <NavLink
                      key={link.to}
                      to={link.to}
                      className={({ isActive }) =>
                        cn(
                          "rounded-full px-3 py-1.5 text-sm",
                          isActive ? "bg-ink text-paper" : "bg-paper text-ink border border-line",
                        )
                      }
                    >
                      {link.label}
                    </NavLink>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
          {agent.access ? <StaleReportNotice /> : null}
          <Outlet />
        </main>
      </div>
      {agent.access ? <AssistantPanel /> : null}
    </div>
  );
}

function Brand({ brand, compact = false }: { brand: ReturnType<typeof defaultBrand>; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-3", compact ? "" : "px-5 py-6")}>
      {brand.logoUrl ? (
        <img src={brand.logoUrl} alt="" className="h-9 w-9 rounded-full border border-white/30 bg-paper object-cover" />
      ) : (
        <span className="grid h-9 w-9 place-items-center rounded-full border-4 bg-paper" style={{ borderColor: brand.accentColor }}>
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: brand.primaryColor }} />
        </span>
      )}
      <span>
        <span className="block font-display text-xl leading-none text-inherit">{brand.appName}</span>
        <span className={cn("block whitespace-nowrap text-[11px] tracking-wide", compact ? "text-muted" : "text-paper/60")}>
          {brand.agencyLabel}
        </span>
      </span>
    </div>
  );
}

function PoweredBy({ brand }: { brand: ReturnType<typeof defaultBrand> }) {
  if (!brand.poweredBy && !brand.supportEmail && !brand.supportPhone) return null;
  return (
    <div className="px-3 pb-2 text-[11px] text-paper/55">
      {brand.supportEmail || brand.supportPhone ? <p>{[brand.supportEmail, brand.supportPhone].filter(Boolean).join(" · ")}</p> : null}
      {brand.poweredBy ? <p>Powered by Retain</p> : null}
    </div>
  );
}

function OwnerNav({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div className="mt-4 border-t border-white/15 pt-3">
      <p className="px-3 text-[11px] uppercase tracking-[0.16em] text-paper/45">Owner</p>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-paper/80 hover:bg-white/5"
      >
        <Shield className="h-4 w-4" />
        Admin
        <ChevronDown className={cn("ml-auto h-4 w-4 transition", open ? "rotate-180" : "")} />
      </button>
      {open ? (
        <div className="mt-1 flex flex-col gap-0.5 pl-4">
          {adminLinks.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              className={({ isActive }) =>
                cn("rounded-lg px-3 py-1.5 text-sm", isActive ? "bg-white/10 text-white" : "text-paper/70 hover:bg-white/5")
              }
            >
              {link.label}
            </NavLink>
          ))}
        </div>
      ) : null}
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

function StaleReportNotice() {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    api<{ carriers: { name: string; stale: boolean }[] }>("/api/carriers")
      .then((result) => setNames(result.carriers.filter((carrier) => carrier.stale).map((carrier) => carrier.name)))
      .catch(() => setNames([]));
  }, []);
  if (!names.length) return null;
  return (
    <div className="mb-4">
      <Notice>
        Upload fresh carrier reports. {names.length} {names.length === 1 ? "carrier has" : "carriers have"} not been imported in over 7 days.{" "}
        <Link className="underline" to="/carriers">My carriers</Link>
      </Notice>
    </div>
  );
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
