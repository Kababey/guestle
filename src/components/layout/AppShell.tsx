import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Award,
  Clock3,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  ScanLine,
  Settings,
  ShieldX,
  Users,
  UserCog,
  X,
} from 'lucide-react';
import type { Role, SessionUser } from '@shared/types';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { usePublicEvent, useSession } from '@/lib/queries';
import { Avatar, Badge, Button, Card, cx, LoadingBlock } from '../ui';
import { BrandMark } from './BrandMark';

const UserCtx = createContext<SessionUser | null>(null);

export function useUser(): SessionUser {
  const user = useContext(UserCtx);
  if (!user) throw new Error('useUser outside AppShell');
  return user;
}

export const isAdmin = (u: SessionUser) => u.role === 'admin' || u.role === 'owner';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  min: Role;
  badge?: number;
}

function useNav(user: SessionUser): NavItem[] {
  const t = useT();
  const items: NavItem[] = [
    { to: '/app/dashboard', label: t('Dashboard'), icon: <LayoutDashboard className="size-[18px]" />, min: 'admin' },
    { to: '/app/scan', label: t('Check-in'), icon: <ScanLine className="size-[18px]" />, min: 'staff' },
    { to: '/app/guests', label: t('Guests'), icon: <Users className="size-[18px]" />, min: 'staff' },
    { to: '/app/emails', label: t('Emails'), icon: <Mail className="size-[18px]" />, min: 'admin' },
    { to: '/app/certificates', label: t('Certificates'), icon: <Award className="size-[18px]" />, min: 'admin' },
    { to: '/app/team', label: t('Team'), icon: <UserCog className="size-[18px]" />, min: 'admin' },
    { to: '/app/settings', label: t('Settings'), icon: <Settings className="size-[18px]" />, min: 'admin' },
  ];
  return items.filter(i => i.min === 'staff' || isAdmin(user));
}

const ADMIN_PATHS = ['/app/dashboard', '/app/emails', '/app/certificates', '/app/team', '/app/settings'];

export function AppShell() {
  const { data, isLoading } = useSession();
  const location = useLocation();
  if (isLoading) return <LoadingBlock />;
  const user = data?.user;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (user.status !== 'approved') return <PendingScreen user={user} />;
  if (!isAdmin(user) && ADMIN_PATHS.some(p => location.pathname.startsWith(p))) return <Navigate to="/app/scan" replace />;
  return (
    <UserCtx.Provider value={user}>
      <Layout user={user} />
    </UserCtx.Provider>
  );
}

export function RoleHome() {
  const user = useUser();
  return <Navigate to={isAdmin(user) ? '/app/dashboard' : '/app/scan'} replace />;
}

function useSignOut() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await api.post('/auth/logout').catch(() => undefined);
    qc.clear();
    navigate('/login', { replace: true });
  };
}

function Layout({ user }: { user: SessionUser }) {
  const t = useT();
  const nav = useNav(user);
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  const isScan = location.pathname.startsWith('/app/scan');
  useEffect(() => setDrawer(false), [location.pathname]);

  const tabs = nav.filter(i => ['/app/dashboard', '/app/scan', '/app/guests'].includes(i.to));

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-surface lg:flex">
        <SidebarContent user={user} nav={nav} />
      </aside>

      {/* Mobile top bar */}
      {!isScan && (
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-surface/85 px-4 backdrop-blur-md lg:hidden">
          <EventTitle compact />
          <Avatar name={user.name ?? user.email} src={user.avatarUrl} size={30} />
        </header>
      )}

      <main className={cx('lg:pl-64', isScan ? '' : 'pb-24 lg:pb-10')}>
        <div className={cx(isScan ? '' : 'mx-auto max-w-6xl px-4 pt-6 sm:px-6 lg:px-10 lg:pt-10')}>
          <Outlet />
        </div>
      </main>

      {/* Mobile tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-md">
          {tabs.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cx('flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium', isActive ? 'text-brand' : 'text-subtle')
              }
            >
              {item.icon}
              {item.label}
            </NavLink>
          ))}
          <button onClick={() => setDrawer(true)} className="flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-subtle">
            <Menu className="size-[18px]" />
            {t('More')}
          </button>
        </div>
      </nav>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button aria-label={t('Close menu')} className="absolute inset-0 animate-fade bg-black/40" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 right-0 flex w-72 max-w-[85%] animate-fade flex-col bg-surface shadow-lg">
            <button onClick={() => setDrawer(false)} aria-label={t('Close menu')} className="absolute top-3 right-3 rounded-lg p-2 text-muted hover:bg-surface-2">
              <X className="size-4" />
            </button>
            <SidebarContent user={user} nav={nav} />
          </div>
        </div>
      )}
    </div>
  );
}

function EventTitle({ compact }: { compact?: boolean }) {
  const { data } = usePublicEvent();
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {data?.logoUrl ? (
        <img src={data.logoUrl} alt="" className={cx('w-auto max-w-28 object-contain', compact ? 'h-7' : 'h-8')} />
      ) : (
        <BrandMark size={compact ? 28 : 32} />
      )}
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold leading-tight">{data?.event.name || 'Guestle'}</p>
        {!compact && data?.event.organizer && <p className="truncate text-xs text-subtle">{data.event.organizer}</p>}
      </div>
    </div>
  );
}

function SidebarContent({ user, nav }: { user: SessionUser; nav: NavItem[] }) {
  const t = useT();
  const signOut = useSignOut();
  const roleLabel = { owner: t('Owner'), admin: t('Admin'), staff: t('Staff') }[user.role];
  return (
    <>
      <div className="flex h-16 items-center border-b border-line px-5">
        <EventTitle />
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
        {nav.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              cx(
                'flex h-10 items-center gap-3 rounded-[10px] px-3 text-sm font-medium transition',
                isActive ? 'bg-brand-soft text-brand' : 'text-muted hover:bg-surface-2 hover:text-fg',
              )
            }
          >
            {item.icon}
            <span className="flex-1">{item.label}</span>
          </NavLink>
        ))}
        <div className="my-3 border-t border-line" />
        <a href="/" target="_blank" rel="noreferrer" className="flex h-10 items-center gap-3 rounded-[10px] px-3 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg">
          <ExternalLink className="size-[18px]" />
          {t('Event page')}
        </a>
      </nav>
      <div className="flex items-center gap-3 border-t border-line p-4">
        <Avatar name={user.name ?? user.email} src={user.avatarUrl} size={34} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{user.name ?? user.email}</p>
          <p className="truncate text-xs text-subtle">{roleLabel}</p>
        </div>
        <button onClick={signOut} title={t('Sign out')} aria-label={t('Sign out')} className="rounded-lg p-2 text-subtle transition hover:bg-surface-2 hover:text-fg">
          <LogOut className="size-4" />
        </button>
      </div>
    </>
  );
}

function PendingScreen({ user }: { user: SessionUser }) {
  const t = useT();
  const qc = useQueryClient();
  const signOut = useSignOut();
  const rejected = user.status === 'rejected';
  useEffect(() => {
    if (rejected) return;
    const id = setInterval(() => qc.invalidateQueries({ queryKey: ['session'] }), 15_000);
    return () => clearInterval(id);
  }, [qc, rejected]);
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm text-center">
        <div className={cx('mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl', rejected ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning')}>
          {rejected ? <ShieldX className="size-6" /> : <Clock3 className="size-6" />}
        </div>
        <h1 className="text-lg font-semibold">{rejected ? t('Access denied') : t('Waiting for approval')}</h1>
        <p className="mt-2 text-sm text-muted">
          {rejected
            ? t('An administrator declined access for {email}.', { email: user.email })
            : t('An administrator needs to approve {email} before you can scan tickets. This page refreshes automatically.', { email: user.email })}
        </p>
        {!rejected && (
          <Badge tone="warning" dot className="mt-4">
            {t('Pending approval')}
          </Badge>
        )}
        <Button variant="secondary" className="mt-6 w-full" onClick={signOut} icon={<LogOut className="size-4" />}>
          {t('Sign out')}
        </Button>
      </Card>
    </div>
  );
}
