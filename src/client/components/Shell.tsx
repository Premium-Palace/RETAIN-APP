import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import {
  Award,
  BookOpen,
  Building2,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  Library,
  Mail,
  Palette,
  PanelLeft,
  ScrollText,
  Settings,
  Shield,
  Trophy,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import { defaultBrand } from "../../domain/brand";
import { useAuth } from "../auth";
import { brandStyle, useDocumentBrand } from "../lib/brand";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import { AssistantPanel } from "./AssistantPanel";
import { DealModal, KpiModal } from "./DealModal";
import { Button } from "./ui/button";

const areas: { match: string; label: string; subtitle: string }[] = [
  { match: "/hq", label: "Agency HQ", subtitle: "Agency HQ" },
  { match: "/pipeline", label: "My Pipeline", subtitle: "My Pipeline" },
  { match: "/tracker", label: "Tracker", subtitle: "Tracker" },
  { match: "/book", label: "Book of Business", subtitle: "Book of Business" },
  { match: "/crm", label: "CRM", subtitle: "CRM" },
  { match: "/leaderboard", label: "Leaderboard", subtitle: "Leaderboard" },
  { match: "/retention", label: "Retention", subtitle: "Retention" },
  { match: "/carriers", label: "Carriers", subtitle: "Carriers" },
  { match: "/licensing", label: "Licensing Center", subtitle: "Licensing Center" },
  { match: "/worksheet", label: "Client Worksheet", subtitle: "Client Worksheet" },
  { match: "/admin/invites", label: "Invites", subtitle: "Invites" },
  { match: "/admin/accounts", label: "Account controls", subtitle: "Account controls" },
  { match: "/admin/subscriptions", label: "Subscriptions", subtitle: "Subscriptions" },
  { match: "/admin/access", label: "Free access", subtitle: "Free access" },
  { match: "/admin/managers", label: "Managers", subtitle: "Managers" },
  { match: "/admin/audit", label: "Audit log", subtitle: "Audit log" },
  { match: "/admin/pipeline", label: "Platform pipeline", subtitle: "Platform pipeline" },
  { match: "/admin/configuration", label: "Configuration", subtitle: "Configuration" },
  { match: "/account", label: "My Account", subtitle: "My Account" },
  { match: "/admin", label: "Admin", subtitle: "Admin" },
  { match: "/branding", label: "Branding", subtitle: "Branding" },
  { match: "/billing", label: "Billing", subtitle: "Billing" },
  { match: "/settings", label: "Account", subtitle: "Account" },
];

type NavItem = { to: string; label: string; icon: LucideIcon };

export function Shell() {
  const { agent, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const brand = agent?.brand ?? defaultBrand();
  const onAdmin = location.pathname.startsWith("/admin");
  const [collapsed, setCollapsed] = useState(localStorage.getItem("retain-sidebar") === "collapsed");
  const [theme, setTheme] = useState(localStorage.getItem("retain-theme") || "dark");
  const [dealOpen, setDealOpen] = useState(false);
  const [kpiOpen, setKpiOpen] = useState(false);
  const [kpiDay, setKpiDay] = useState("");
  const [attention, setAttention] = useState({ missingLicense: false, approvedUnpaid: 0, atRisk: 0, lapsed: 0 });
  useDocumentBrand(agent ? brand : null);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("retain-theme", theme);
  }, [theme]);
  useEffect(() => {
    if (!agent?.access) return;
    api<typeof attention>("/api/attention").then(setAttention).catch(() => undefined);
  }, [agent?.access, location.pathname]);

  if (loading) return <FullPage label="Opening..." />;
  if (!agent) return <Navigate to="/login" replace />;
  const open = location.pathname === "/billing" || location.pathname === "/settings" || location.pathname === "/account" || (onAdmin && agent.platformOwner);
  if (!agent.access && !open) return <Navigate to="/billing" replace />;
  if (onAdmin && !agent.platformOwner) return <Navigate to="/tracker" replace />;

  const area = [...areas].sort((a, b) => b.match.length - a.match.length).find((item) => location.pathname === item.match || location.pathname.startsWith(`${item.match}/`)) ?? { subtitle: "Tracker" };
  const role = agent.platformOwner ? "Owner" : agent.teamRole === "manager" ? "Manager" : "Agent";
  const canManage = agent.teamRole === "manager" || agent.platformOwner;
  const nav: NavItem[] = [
    ...(canManage ? [{ to: "/hq", label: "Agency HQ", icon: LayoutDashboard }] : []),
    { to: "/pipeline", label: "My Pipeline", icon: GitBranch },
    { to: "/tracker", label: "Tracker", icon: ClipboardList },
    { to: "/book", label: "Book of Business", icon: Library },
    { to: "/crm", label: "CRM", icon: Users },
    { to: "/leaderboard", label: "Leaderboard", icon: Trophy },
    { to: "/carriers", label: "Carriers", icon: Building2 },
    { to: "/licensing", label: "Licensing Center", icon: Award },
    { to: "/worksheet", label: "Client Worksheet", icon: FileSpreadsheet },
    { to: "/retention", label: "Retention", icon: Shield },
  ];
  const ownerNav: NavItem[] = [
    ...(agent.platformOwner
      ? [
          { to: "/admin/overview", label: "Admin", icon: BookOpen },
          { to: "/admin/pipeline", label: "Pipeline", icon: GitBranch },
          { to: "/admin/configuration", label: "Configuration", icon: Settings },
          { to: "/admin/invites", label: "Invites", icon: Mail },
          { to: "/admin/accounts", label: "Account controls", icon: UserCog },
          { to: "/admin/subscriptions", label: "Subscriptions", icon: CreditCard },
          { to: "/admin/access", label: "Free access", icon: KeyRound },
          { to: "/admin/managers", label: "Managers", icon: Users },
          { to: "/admin/audit", label: "Audit log", icon: ScrollText },
        ]
      : []),
    ...(canManage
      ? [
          { to: "/branding", label: "Branding", icon: Palette },
          { to: "/billing", label: "Billing", icon: CreditCard },
          { to: "/settings", label: "Account", icon: Settings },
        ]
      : []),
  ];

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    navigate("/login");
    window.location.reload();
  }

  return (
    <div className={cn("min-h-screen md:grid", collapsed ? "md:grid-cols-[84px_1fr]" : "md:grid-cols-[260px_1fr]")} style={brandStyle(brand, theme as "light" | "dark" | "ocean")}>
      <aside className="flex flex-col bg-[#0a0a0a] text-[#f5f5f5] md:sticky md:top-0 md:h-screen">
        <div className={cn("flex items-center gap-3 px-4 py-5", collapsed && "justify-center px-2")}>
          {brand.logoUrl ? <img src={brand.logoUrl} alt="" className="h-10 w-10 rounded-xl object-cover" /> : <span className="grid h-10 w-10 place-items-center rounded-xl bg-teal text-sm font-semibold text-[color:var(--color-on-accent,#0a0a0a)]">{brand.agencyLabel.slice(0, 1)}</span>}
          {collapsed ? null : (
            <span>
              <span className="block text-sm font-semibold">{brand.agencyLabel}</span>
              <span className="block text-xs text-[#8ea4ae]">{area.subtitle}</span>
            </span>
          )}
        </div>
        <div className={cn("grid gap-2 px-3", collapsed && "px-2")}>
          <Button type="button" onClick={() => setDealOpen(true)}>{collapsed ? "Deal" : "Submit Deal"}</Button>
          <Button type="button" variant="outline" onClick={() => { setKpiDay(""); setKpiOpen(true); }}>{collapsed ? "KPIs" : "Submit KPIs"}</Button>
        </div>
        <nav className="mt-4 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2">
          {nav.map((link) => (
            <SideLink key={link.to} link={link} collapsed={collapsed} />
          ))}
        </nav>
        {ownerNav.length ? (
          <div className="shrink-0 border-t border-white/10 px-2 py-3">
            {collapsed ? null : <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-teal">Owner</p>}
            <nav className="flex flex-col gap-1">
              {ownerNav.map((link) => (
                <SideLink key={link.to} link={link} collapsed={collapsed} />
              ))}
            </nav>
          </div>
        ) : null}
        <div className="shrink-0 space-y-2 border-t border-white/10 p-3">
          <div className={cn("flex gap-1", collapsed && "flex-col")}>
            {(["light", "dark", "ocean"] as const).map((item) => (
              <button key={item} type="button" onClick={() => setTheme(item)} className={cn("rounded-md px-2 py-1 text-xs capitalize", theme === item ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "text-[#b5b5b5]")}>{collapsed ? item.slice(0, 1) : item}</button>
            ))}
          </div>
          <Link to="/account" className={cn("block rounded-lg bg-white/5 px-3 py-2 text-xs hover:bg-white/10", collapsed && "px-1 text-center")} title="My Account">
            <p className="font-medium">{collapsed ? agent.name.slice(0, 1) : agent.name}</p>
            {collapsed ? null : <p className="text-[#8ea4ae]">{role} · My Account</p>}
          </Link>
          <button type="button" className="flex w-full items-center gap-2 text-xs text-[#8ea4ae]" onClick={() => {
            const next = !collapsed;
            setCollapsed(next);
            localStorage.setItem("retain-sidebar", next ? "collapsed" : "open");
          }}>
            <PanelLeft className="h-4 w-4" />
            {collapsed ? null : "Collapse"}
          </button>
          <button type="button" className="text-xs text-[#8ea4ae]" onClick={() => void logout()}>{collapsed ? "Out" : "Sign out"}</button>
        </div>
      </aside>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-card/80 px-4 py-2 text-xs uppercase tracking-wide">
          <span className="font-semibold text-copper">Needs attention</span>
          {attention.missingLicense ? <Link className="rounded-full bg-copper/15 px-2 py-1 text-copper" to="/licensing">Add your state license numbers</Link> : null}
          {attention.approvedUnpaid ? <Link className="rounded-full bg-purple-400/15 px-2 py-1" to="/book">{attention.approvedUnpaid} approved deals unpaid 15+ days</Link> : null}
          {attention.atRisk ? <Link className="rounded-full bg-danger/15 px-2 py-1" to="/retention">{attention.atRisk} at risk</Link> : null}
          {attention.lapsed ? <Link className="rounded-full bg-danger/15 px-2 py-1" to="/at-risk">{attention.lapsed} lapsed</Link> : null}
        </div>
        <main className="mx-auto w-full max-w-6xl px-4 py-6">
          <BackControl />
          <Outlet context={{ openKpi: (day: string) => { setKpiDay(day); setKpiOpen(true); } }} />
        </main>
        <footer className="px-4 pb-6 text-center text-[11px] uppercase tracking-[0.18em] text-muted">{brand.agencyLabel} · Internal · Confidential</footer>
      </div>
      {agent.access ? <AssistantPanel /> : null}
      <DealModal open={dealOpen} onOpenChange={setDealOpen} onSaved={() => window.location.reload()} />
      <KpiModal open={kpiOpen} onOpenChange={setKpiOpen} day={kpiDay} onSaved={() => window.location.reload()} />
    </div>
  );
}

function BackControl() {
  const navigate = useNavigate();
  const location = useLocation();
  const stack = useRef<string[]>([]);
  useEffect(() => {
    const path = `${location.pathname}${location.search}`;
    const last = stack.current.at(-1);
    if (last === path) return;
    if (stack.current.at(-2) === path) stack.current.pop();
    else stack.current.push(path);
  }, [location.pathname, location.search]);
  if (location.pathname === "/" || location.pathname === "/tracker") return null;
  function back() {
    const previous = stack.current.length > 1 ? stack.current[stack.current.length - 2] : "";
    if (previous) {
      stack.current.pop();
      navigate(previous);
      return;
    }
    const parts = location.pathname.split("/").filter(Boolean);
    parts.pop();
    navigate(parts.length ? `/${parts.join("/")}` : "/tracker");
  }
  return (
    <button type="button" aria-label="Back" className="mb-4 inline-flex items-center gap-1 text-sm text-teal" onClick={back}>
      ← Back
    </button>
  );
}

function SideLink({ link, collapsed }: { link: NavItem; collapsed: boolean }) {
  const Icon = link.icon;
  return (
    <NavLink
      to={link.to}
      title={link.label}
      className={({ isActive }) => cn("flex items-center gap-2 rounded-lg px-3 py-2 text-sm", isActive ? "bg-teal text-[color:var(--color-on-accent,#0a0a0a)]" : "text-[#d5d5d5] hover:bg-white/5", collapsed && "justify-center px-2")}
    >
      <Icon className="h-4 w-4 shrink-0" />
      {collapsed ? null : link.label}
    </NavLink>
  );
}

export function FullPage({ label }: { label: string }) {
  return <div className="grid min-h-screen place-items-center text-sm text-muted">{label}</div>;
}

export function Notice({ children, tone = "error" }: { children: React.ReactNode; tone?: "error" | "ok" }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("rounded-lg border px-3 py-2 text-sm", tone === "error" ? "border-danger/30 bg-danger/5 text-danger" : "border-teal/30 bg-teal/5 text-teal-dark")}>
      {children}
    </div>
  );
}
