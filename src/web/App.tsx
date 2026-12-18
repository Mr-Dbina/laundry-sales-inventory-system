import { useQueryClient } from '@tanstack/react-query';
import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { PermissionKey } from '../shared/permissions';
import { Layout } from './components/Layout';
import { ToastProvider, useToast } from './components/Toast';
import { SkeletonRows } from './components/ui';
import { qk, setUnauthorizedHandler, type User } from './lib/api';
import { can, homePath, isOwner, useMe } from './lib/auth';
import { ErrorPage } from './pages/ErrorPage';
import { InventoryPage } from './pages/Inventory';
import { LoginPage, type LoginState } from './pages/Login';
import { OrderDetailPage } from './pages/OrderDetail';
import { OrdersPage } from './pages/Orders';
import { ReportsPage } from './pages/Reports';
import { SettingsPage } from './pages/Settings';
import { StaffPage } from './pages/Staff';

// Recharts is only needed on the Dashboard; keep it out of the first load.
const DashboardPage = lazy(() =>
  import('./pages/Dashboard').then((m) => ({ default: m.DashboardPage })),
);

/** Session expired mid-task: drop the user and go to Login, remembering where we were. */
function SessionWatcher() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (location.pathname === '/login') return;
      toast('Session expired. Please sign in again.', 'neutral');
      navigate('/login', {
        replace: true,
        state: { from: location, expired: true } satisfies LoginState,
      });
      qc.setQueryData(qk.me, null);
    });
  }, [qc, navigate, location, toast]);
  return null;
}

function Guard({
  user,
  perm,
  owner,
  children,
}: {
  user: User;
  perm?: PermissionKey;
  owner?: boolean;
  children: ReactNode;
}) {
  if ((owner && !isOwner(user)) || (perm && !can(user, perm)))
    return <ErrorPage kind="403" user={user} />;
  return <>{children}</>;
}

/** Where Login should send the user back to (deep link or session-expired page). */
const returnPath = (s: LoginState) =>
  s?.from && s.from.pathname !== '/login' ? `${s.from.pathname}${s.from.search}` : null;

function AppRoutes() {
  const me = useMe();
  const location = useLocation();
  if (me.isPending)
    return (
      <div className="p-8">
        <SkeletonRows />
      </div>
    );
  if (me.isError) return <ErrorPage kind="500" onRetry={() => me.refetch()} />;
  const user = me.data;

  if (!user)
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="*"
          element={
            <Navigate
              to="/login"
              replace
              state={(location.state as LoginState) ?? { from: location }}
            />
          }
        />
      </Routes>
    );

  return (
    <Routes>
      <Route
        path="/login"
        element={
          <Navigate to={returnPath(location.state as LoginState) ?? homePath(user)} replace />
        }
      />
      <Route element={<Layout user={user} />}>
        <Route index element={<Navigate to={homePath(user)} replace />} />
        <Route
          path="dashboard"
          element={
            <Guard user={user} perm="analytics.view">
              <Suspense fallback={<SkeletonRows />}>
                <DashboardPage user={user} />
              </Suspense>
            </Guard>
          }
        />
        <Route path="orders" element={<OrdersPage user={user} />} />
        <Route path="orders/:id" element={<OrderDetailPage user={user} />} />
        <Route
          path="inventory"
          element={
            <Guard user={user} perm="inventory.view">
              <InventoryPage user={user} />
            </Guard>
          }
        />
        <Route
          path="reports"
          element={
            <Guard user={user} perm="analytics.view">
              <ReportsPage />
            </Guard>
          }
        />
        <Route
          path="staff"
          element={
            <Guard user={user} owner>
              <StaffPage />
            </Guard>
          }
        />
        <Route
          path="settings"
          element={
            <Guard user={user} owner>
              <SettingsPage />
            </Guard>
          }
        />
        <Route path="*" element={<ErrorPage kind="404" user={user} />} />
      </Route>
    </Routes>
  );
}

/** Render errors fall back to the 500 screen instead of a blank page. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <ErrorPage kind="500" /> : this.props.children;
  }
}

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <Boundary>
          <SessionWatcher />
          <AppRoutes />
        </Boundary>
      </ToastProvider>
    </BrowserRouter>
  );
}
