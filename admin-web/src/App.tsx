import { Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { useAuth } from './lib/auth';
import { HelpPage } from './pages/HelpPage';
import { AccountPage } from './pages/AccountPage';
import { BillingPage } from './pages/BillingPage';
import { ClientDetailPage, ClientsPage } from './pages/ClientsPage';
import { CrmPage } from './pages/CrmPage';
import { LoginPage } from './pages/LoginPage';
import { MigrationsPage } from './pages/MigrationsPage';
import { OverviewPage } from './pages/OverviewPage';
import { PlansPage } from './pages/PlansPage';
import { TeamPage } from './pages/TeamPage';

function Protected() {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-8 text-sm text-zinc-500">…</p>;
  if (!user) return <Navigate to="/login" replace />;
  return <Shell />;
}

export default function App() {
  const { can } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Protected />}>
        <Route index element={can('clients.read') ? <OverviewPage /> : <CrmPage />} />
        <Route path="crm" element={<CrmPage />} />
        <Route path="clients" element={<ClientsPage />} />
        <Route path="clients/:id" element={<ClientDetailPage />} />
        <Route path="plans" element={<PlansPage />} />
        <Route path="billing" element={<BillingPage />} />
        <Route path="migrations" element={<MigrationsPage />} />
        <Route path="team" element={<TeamPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="help" element={<HelpPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
