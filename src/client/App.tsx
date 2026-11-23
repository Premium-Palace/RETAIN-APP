import { Navigate, Route, Routes } from "react-router";
import { Shell } from "./components/Shell";
import { AlertsPage } from "./pages/AlertsPage";
import { AdminInvitesPage } from "./pages/admin/InvitesPage";
import { AccountDetailPage, AdminAccessPage, AdminAccountsPage, AdminAuditPage, AdminManagersPage, AdminOverviewPage, AdminSubscriptionsPage } from "./pages/admin/pages";
import { LoginPage, SignupPage, TeamSignInPage } from "./pages/AuthPages";
import { BrandingPage } from "./pages/BrandingPage";
import { BillingPage } from "./pages/BillingPage";
import { BookPage } from "./pages/BookPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { FollowUpsPage } from "./pages/FollowUpsPage";
import { CarriersPage } from "./pages/CarriersPage";
import { ImportPage } from "./pages/ImportPage";
import { JoinPage } from "./pages/JoinPage";
import { MessagesPage } from "./pages/MessagesPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { SettingsPage } from "./pages/SettingsPage";

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/t/:slug" element={<TeamSignInPage />} />
      <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
      <Route path="/join/:token" element={<JoinPage />} />
      <Route element={<Shell />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/book" element={<BookPage view="book" />} />
        <Route path="/at-risk" element={<BookPage view="at-risk" />} />
        <Route path="/pending" element={<BookPage view="pending" />} />
        <Route path="/follow-ups" element={<FollowUpsPage />} />
        <Route path="/messages" element={<MessagesPage />} />
        <Route path="/import" element={<ImportPage />} />
        <Route path="/carriers" element={<CarriersPage />} />
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route path="/billing" element={<BillingPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/branding" element={<BrandingPage />} />
        <Route path="/admin" element={<Navigate to="/admin/overview" replace />} />
        <Route path="/admin/overview" element={<AdminOverviewPage />} />
        <Route path="/admin/accounts" element={<AdminAccountsPage />} />
        <Route path="/admin/accounts/:accountId" element={<AccountDetailPage />} />
        <Route path="/admin/subscriptions" element={<AdminSubscriptionsPage />} />
        <Route path="/admin/access" element={<AdminAccessPage />} />
        <Route path="/admin/managers" element={<AdminManagersPage />} />
        <Route path="/admin/audit" element={<AdminAuditPage />} />
        <Route path="/admin/invites" element={<AdminInvitesPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
