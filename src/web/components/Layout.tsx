// CMP-3 / Doc 3 Part B §8: 240 px sidebar ≥ 1024, 64 px icon rail 640–1023, drawer < 640.
// Max 5 items, gated by permission/role.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Boxes,
  ChartLine,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ReceiptText,
  Settings as SettingsIcon,
  Sun,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { createContext, useContext, useEffect, useState } from 'react';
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
}: {
  user: User;
  wide: boolean;
  onNavigate?: () => void;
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
  // Shows the current mode; one click switches to the other.
  const dark = theme.current === 'dark';
  const ThemeIcon = dark ? Moon : Sun;
  const themeLabel = dark ? 'Dark mode' : 'Light mode';
  const themeTitle = `${themeLabel}. Switch to ${dark ? 'light' : 'dark'} mode`;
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
      {/* Footer, top to bottom: mode toggle, Sign out, who is signed in. */}
      <div className="flex flex-col gap-1 border-t border-border pt-2">
        <button
          type="button"
          onClick={theme.toggle}
          title={themeTitle}
          aria-label={themeTitle}
          className={
            wide
              ? 'relative mx-3 my-1 h-11 w-36 rounded-full border border-border bg-bg text-muted'
              : cx(row, 'justify-center px-0')
          }
        >
          <span
            className={cx(
              wide &&
                'absolute inset-y-0 left-0 grid w-11 place-items-center rounded-full border border-border bg-surface-2 shadow-md transition-transform duration-200',
              wide && dark && 'translate-x-[98px]',
            )}
          >
            <ThemeIcon aria-hidden className="size-5" strokeWidth={1.5} />
          </span>
          <span
            className={cx(
              wide
                ? 'absolute inset-y-0 flex items-center text-xs leading-tight font-bold uppercase'
                : 'sr-only',
              wide && (dark ? 'left-4' : 'right-4'),
            )}
          >
            {themeLabel}
          </span>
        </button>
        <button
          type="button"
          onClick={logout}
          title={wide ? undefined : 'Sign out'}
          className={cx(row, !wide && 'justify-center px-0')}
        >
          <LogOut aria-hidden className="size-5 shrink-0" strokeWidth={1.5} />
          <span className={cx(!wide && 'sr-only')}>Sign out</span>
        </button>
        {wide && (
          <div data-testid="signed-in-as" className="truncate px-3 py-1 text-sm text-muted">
            {owner ? 'owner' : `staff:${user.displayName}`}
          </div>
        )}
      </div>
    </div>
  );
}

export function Layout({ user }: { user: User }) {
  const [title, setTitle] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false); // mobile
  const online = useOnline();
  const desktop = useMedia('(min-width: 1024px)');

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawerOpen(false);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  return (
    <TitleContext.Provider value={setTitle}>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-surface-2 px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>

      {/* Tablet icon rail + desktop sidebar */}
      <aside className="app-sidebar fixed inset-y-0 left-0 z-30 hidden w-16 border-r border-border bg-surface sm:block lg:w-60">
        <SidebarBody user={user} wide={desktop} />
      </aside>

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

      <div className="min-w-0 sm:pl-16 lg:pl-60">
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
