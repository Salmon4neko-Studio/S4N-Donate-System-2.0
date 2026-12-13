import { Navigate, Outlet, Route, Routes } from "react-router";
import { Note } from "@/components/fields";
import { PendingLine } from "@/components/public-page";
import { Shell } from "@/components/shell";
import { useAuth } from "@/lib/auth";
import { DashboardPage } from "@/pages/dashboard";
import { DonatePage } from "@/pages/donate";
import { DonateSettingsPage } from "@/pages/donate-settings";
import { DonateCheckoutPage } from "@/pages/donate-checkout";
import { DonatePayPage } from "@/pages/donate-pay";
import { DonateCancelledPage, DonateResultPage } from "@/pages/donate-result";
import { DonationsPage } from "@/pages/donations";
import { LoginPage } from "@/pages/login";
import { MarketplaceDetailPage } from "@/pages/marketplace-detail";
import { MarketplacePage } from "@/pages/marketplace";
import { OverlayLinkPage } from "@/pages/overlay-link";
import { PaymentSettingsPage } from "@/pages/payment-settings";
import { PluginSettingsPage } from "@/pages/plugin-settings";
import { PluginsPage } from "@/pages/plugins";
import { SetupPage } from "@/pages/setup";

export function App() {
  return (
    <Routes>
      <Route path="setup" element={<SetupPage />} />
      <Route path="login" element={<LoginPage />} />
      <Route path="donate" element={<DonatePage />} />
      <Route path="donate/checkout" element={<DonateCheckoutPage />} />
      <Route path="donate/pay" element={<DonatePayPage />} />
      <Route path="donate/result" element={<DonateResultPage />} />
      <Route path="donate/cancelled" element={<DonateCancelledPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<Shell />}>
          <Route index element={<DashboardPage />} />
          <Route path="donations" element={<DonationsPage />} />
          <Route path="plugins" element={<PluginsPage />} />
          <Route path="plugins/payments" element={<PaymentSettingsPage />} />
          <Route path="plugins/:pluginId/settings" element={<PluginSettingsPage />} />
          <Route path="marketplace" element={<MarketplacePage />} />
          <Route path="marketplace/:pluginId" element={<MarketplaceDetailPage />} />
          <Route path="overlay" element={<OverlayLinkPage />} />
          <Route path="donate-page" element={<DonateSettingsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function RequireAuth() {
  const auth = useAuth();
  if (auth.snapshot.status === "loading") {
    return <PendingLine>正在確認工作階段…</PendingLine>;
  }
  if (auth.snapshot.status === "unavailable") {
    return (
      <PendingLine>
        <Note tone="danger">核心 API 沒有回應。請確認資料庫已啟動，並且 `pnpm dev` 正在跑。</Note>
      </PendingLine>
    );
  }
  if (auth.snapshot.status === "anonymous") {
    return <Navigate to={auth.snapshot.needsSetup ? "/setup" : "/login"} replace />;
  }
  return <Outlet />;
}
