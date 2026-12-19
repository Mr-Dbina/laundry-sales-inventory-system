// CMP-3 / Doc 3 Part B §8: 240 px sidebar (collapsible) ≥ 1024, 64 px rail 640–1023 (expands
// as overlay), drawer < 640. Max 6 items, gated by permission/role.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Boxes,
  ChartLine,
  ChevronsLeft,
  ChevronsRight,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ReceiptText,
  Settings as SettingsIcon,
  Sun,
  Users,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import type { PermissionKey } from '../../shared/permissions';
import { api, OFFLINE_ERROR, qk, type Settings, type User } from '../lib/api';
import { cacheShopName, can, cachedShopName, isOwner } from '../lib/auth';
import { useOnline } from '../lib/net';
import { useTheme } from '../lib/theme';
import { NewOrderHost } from '../pages/NewOrder';
import { cx, Logo } from './ui';

type NavItem = { to: string; label: string; icon: LucideIcon; perm?: PermissionKey; owner?: true };
const NAV: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, perm: 'analytics.view' },
  { to: '/orders', label: 'Orders', icon: ReceiptText },
  { to: '/inventory', label: 'Inventory', icon: Boxes, perm: 'inventory.view' },
  { to: '/reports', label: 'Reports', icon: ChartLine, perm: 'analytics.view' },
  { to: '/staff', label: 'Staff', icon: Users, owner: true },
  { to: '/settings', label: 'Settings', icon: SettingsIcon, owner: true },
];

const TitleContext = createContext<(t: string) => void>(() => {});
/** Sets the mobile top-bar title and the document title. */
export function usePageTitle(title: string) {
  const set = useContext(TitleContext);
  useEffect(() => {
    set(title);
    document.title = `${title} · LaundryTrack`;
  }, [set, title]);
}

function SidebarBody({
  user,
  wide,
  onNavigate,
  footerExtra,
}: {
  user: User;
  wide: boolean;
  onNavigate?: () => void;
  footerExtra?: ReactNode;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const theme = useTheme();
  const owner = isOwner(user);
  const settings = useQuery({
    queryKey: qk.settings,
    queryFn: () => api<Settings>('GET', '/settings'),
    enabled: owner,
  });
  const shopName = settings.data?.['shop.name'] ?? cachedShopName();
  useEffect(() => cacheShopName(settings.data?.['shop.name'] ?? null), [settings.data]);
  const lowStock = useQuery({
    queryKey: qk.summary('nav'),
    queryFn: () => api<{ lowStockCount: number }>('GET', '/analytics/summary'),
    enabled: owner,
    staleTime: 60_000,
  }).data?.lowStockCount;

  const logout = async () => {
    await api('POST', '/auth/logout').catch(() => {});
    qc.clear();
    qc.setQueryData(qk.me, null);
    navigate('/login', { replace: true });
  };

  const items = NAV.filter((n) => (n.owner ? owner : !n.perm || can(user, n.perm)));
  const ThemeIcon = theme.current === 'dark' ? Sun : Moon;
  const themeLabel = theme.current === 'dark' ? 'Light mode' : 'Dark mode';
  const row =
    'relative flex min-h-11 items-center gap-3 rounded-[10px] px-3 font-semibold text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-text';

  return (
    <div className="flex h-full flex-col gap-1 p-2">
      <div className={cx('flex items-center gap-3 px-1 pt-1 pb-4', !wide && 'justify-center px-0')}>
        <Logo />
        <div className={cx('min-w-0 leading-tight', !wide && 'sr-only')}>
          <b className="block truncate text-[17px]">{shopName}</b>
          <small className="text-muted">LaundryTrack</small>
        </div>
      </div>
      <nav aria-label="Main" className="flex flex-col gap-1">
        {items.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            onClick={onNavigate}
            title={wide ? undefined : label}
            className={({ isActive }) =>
              cx(
                row,
                !wide && 'justify-center px-0',
                isActive &&
                  'bg-surface-2 text-accent-text before:absolute before:inset-y-2 before:-left-2 before:w-[3px] before:rounded-r-[3px] before:bg-gold',
              )
            }
          >
            <Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.5} />
            <span className={cx(!wide && 'sr-only')}>{label}</span>
            {to === '/inventory' && owner && !!lowStock && (
              <span
                className={cx(
                  'rounded-full bg-warning/15 px-2 text-xs font-bold text-warning',
                  wide ? 'ml-auto' : 'absolute top-1 right-1',
                )}
                aria-label={`${lowStock} low stock`}
              >
                {lowStock}
              </span>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="flex-1" />
      <button
        type="button"
        onClick={theme.toggle}
        title={wide ? undefined : themeLabel}
        className={cx(row, !wide && 'justify-center px-0')}
      >
        <ThemeIcon aria-hidden className="size-5 shrink-0" strokeWidth={1.5} />
        <span className={cx(!wide && 'sr-only')}>{themeLabel}</span>
      </button>
      <div className={cx('border-t border-border pt-2', !wide && 'text-center')}>
        {wide && (
          <div className="px-3 pb-1 text-sm">
            <div className="truncate font-medium">{user.displayName}</div>
            <div className="text-muted">{owner ? 'Owner' : 'Staff'}</div>
          </div>
        )}
        <button
          type="button"
          onClick={logout}
          title={wide ? undefined : 'Sign out'}
          className={cx(row, 'w-full', !wide && 'justify-center px-0')}
        >
          <LogOut aria-hidden className="size-5 shrink-0" strokeWidth={1.5} />
          <span className={cx(!wide && 'sr-only')}>Sign out</span>
        </button>
        {footerExtra}
      </div>
    </div>
  );
}

const COLLAPSE_KEY = 'lt-sidebar-collapsed';

export function Layout({ user }: { user: User }) {
  const [title, setTitle] = useState('');
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const [railOpen, setRailOpen] = useState(false); // tablet overlay
  const [drawerOpen, setDrawerOpen] = useState(false); // mobile
  const online = useOnline();

  useEffect(() => {
    if (!drawerOpen && !railOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        setRailOpen(false);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [drawerOpen, railOpen]);

  const toggleCollapsed = () => {
    localStorage.setItem(COLLAPSE_KEY, collapsed ? '0' : '1');
    setCollapsed(!collapsed);
  };

  const collapseBtn = (
    <>
      {/* Desktop: collapse/expand, saved per browser. Tablet: expand rail as overlay. */}
      <button
        type="button"
        onClick={toggleCollapsed}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        className="mt-1 hidden min-h-11 w-full items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text lg:flex"
      >
        {collapsed ? (
          <ChevronsRight aria-hidden className="size-5" />
        ) : (
          <ChevronsLeft aria-hidden className="size-5" />
        )}
      </button>
      <button
        type="button"
        onClick={() => setRailOpen((o) => !o)}
        aria-label={railOpen ? 'Collapse sidebar' : 'Expand sidebar'}
        aria-expanded={railOpen}
        className="mt-1 flex min-h-11 w-full items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text lg:hidden"
      >
        {railOpen ? (
          <ChevronsLeft aria-hidden className="size-5" />
        ) : (
          <ChevronsRight aria-hidden className="size-5" />
        )}
      </button>
    </>
  );

  return (
    <TitleContext.Provider value={setTitle}>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-surface-2 px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>

      {/* Tablet rail + desktop sidebar */}
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-30 hidden border-r border-border bg-surface transition-[width] duration-200 sm:block',
          railOpen ? 'w-60 shadow-2xl' : 'w-16',
          !collapsed && 'lg:w-60 lg:shadow-none',
        )}
      >
        <WideAware railOpen={railOpen} collapsed={collapsed}>
          {(wide) => (
            <SidebarBody
              user={user}
              wide={wide}
              onNavigate={() => setRailOpen(false)}
              footerExtra={collapseBtn}
            />
          )}
        </WideAware>
      </aside>
      {railOpen && (
        <div
          aria-hidden
          onClick={() => setRailOpen(false)}
          className="fixed inset-0 z-20 hidden bg-overlay sm:block lg:hidden"
        />
      )}

      {/* Mobile top bar + drawer */}
      <header className="sticky top-0 z-20 flex min-h-14 items-center gap-2 border-b border-border bg-surface px-2 sm:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open menu"
          aria-expanded={drawerOpen}
          className="flex size-11 items-center justify-center rounded-lg hover:bg-surface-2"
        >
          <Menu aria-hidden className="size-5" />
        </button>
        <Logo className="size-9 rounded-[10px] text-xs" />
        <span className="truncate font-semibold">{title}</span>
      </header>
      {drawerOpen && (
        <div className="fixed inset-0 z-40 sm:hidden">
          <div
            aria-hidden
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-overlay"
          />
          <aside
            aria-label="Menu"
            className="absolute inset-y-0 left-0 w-4/5 max-w-xs border-r border-border bg-surface shadow-2xl"
          >
            <SidebarBody user={user} wide onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className={cx('min-w-0 sm:pl-16', !collapsed && 'lg:pl-60')}>
        {!online && (
          <div
            role="alert"
            className="sticky top-14 z-10 flex items-center justify-center gap-2 border-b border-warning bg-surface-2 px-4 py-2 text-sm sm:top-0"
          >
            <WifiOff aria-hidden className="size-4" />
            {OFFLINE_ERROR}
          </div>
        )}
        <main
          id="main"
          className="mx-auto max-w-[1200px] px-4 pt-4 pb-24 sm:px-6 sm:pt-6 sm:pb-6 lg:px-8 lg:pt-8"
        >
          <Outlet />
        </main>
      </div>
      <NewOrderHost user={user} />
    </TitleContext.Provider>
  );
}

/** Labels show when the sidebar is wide: desktop expanded, or tablet overlay open. */
function WideAware({
  railOpen,
  collapsed,
  children,
}: {
  railOpen: boolean;
  collapsed: boolean;
  children: (wide: boolean) => ReactNode;
}) {
  const desktop = useMedia('(min-width: 1024px)');
  return <>{children(railOpen || (desktop && !collapsed))}</>;
}

function useMedia(query: string) {
  const [match, setMatch] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}
